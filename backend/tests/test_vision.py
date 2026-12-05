"""Gemini scan: request shape, parsing, box conversion, catalog merge, fallback and failures.

No network: the Gemini client is replaced by a fake, or by the real SDK on an httpx
MockTransport.
"""

import base64
import dataclasses
import json
from types import SimpleNamespace

import httpx
import pytest
from google.genai._interactions import APITimeoutError, BadRequestError, NotFoundError

from app.catalog import Catalog, ComponentInfo, ItemInfo, LikelyInsideSpec
from app.config import get_settings
from app.models import FollowUp, Hazard
from app.services import vision
from app.services.scan_store import SampleAnnotations

JPEG = b"\xff\xd8\xff\xe0 not a real photo, the fake client never decodes it"
META = vision.ScanMeta(
    scan_id="abc123def456",
    image_url="/api/scan/abc123def456/image",
    image_width=1000,
    image_height=750,
    created_at="2026-12-05T12:00:00+00:00",
)


def _component(cid: str, label: str, test_id: str | None = None, hazard: str | None = None) -> ComponentInfo:
    return ComponentInfo(
        id=cid,
        label=label,
        what_it_does=f"What {cid} does.",
        why_useful=f"Why {cid} helps.",
        how_to_check=f"How to check {cid}.",
        test_id=test_id,
        hazard=hazard,
    )


def _likely(cid: str) -> LikelyInsideSpec:
    return LikelyInsideSpec(component_type=cid, why_likely=f"{cid} is common.", how_to_confirm=f"Confirm {cid}.")


@pytest.fixture()
def catalog(monkeypatch) -> Catalog:
    components = [
        _component("scroll_wheel", "Scroll wheel", "scroll_test"),
        _component("usb_cable", "USB cable", "scroll_test"),
        _component("mouse_button", "Mouse buttons", "button_test"),
        _component("scroll_encoder", "Scroll encoder (inside)", "scroll_test"),
        _component("controller_board", "USB controller board (inside)", "scroll_test"),
        _component("optical_sensor", "Optical motion sensor (underside)"),
        _component("li_ion_battery", "Lithium-ion battery", hazard="lithium_battery"),
    ]
    items = [
        ItemInfo(
            id="wired_mouse",
            label="Wired USB mouse",
            aliases=["mouse", "optical mouse"],
            usb_powered=True,
            visible_components=["scroll_wheel", "mouse_button", "usb_cable"],
            likely_inside=[_likely("scroll_encoder"), _likely("controller_board"), _likely("optical_sensor")],
            pathway="build",
            pathway_note="Intact and powered by USB.",
            follow_ups=[
                FollowUp(kind="photo", prompt="Optional: take a close-up of the label on the underside.", reason="Exact size."),
                FollowUp(kind="test", prompt="Roll the wheel through the five targets.", reason="Proves it works.", test_id="scroll_test"),
            ],
        ),
        ItemInfo(
            id="smartphone",
            label="Smartphone",
            usb_powered=False,
            visible_components=[],
            hazards=[Hazard(kind="lithium_battery", note="Catalog battery note.")],
            pathway="collect",
            pathway_note="Take it to a battery drop-off.",
        ),
    ]
    cat = Catalog(
        components={c.id: c for c in components},
        items={i.id: i for i in items},
        projects=[],
        venues=[],
        needs=[],
    )
    monkeypatch.setattr(vision, "get_catalog", lambda: cat)
    return cat


@pytest.fixture()
def keyed(monkeypatch):
    settings = dataclasses.replace(
        get_settings(), gemini_api_key="test-key", gemini_model="primary-model", gemini_fallback_model="fallback-model"
    )
    monkeypatch.setattr(vision, "get_settings", lambda: settings)
    return settings


class FakeClient:
    """Stands in for genai.Client: each create() call pops the next outcome."""

    def __init__(self, outcomes):
        self.outcomes = list(outcomes)
        self.calls: list[dict] = []
        self.closed = False
        self.interactions = SimpleNamespace(create=self._create)

    def _create(self, **kwargs):
        self.calls.append(kwargs)
        outcome = self.outcomes.pop(0)
        if isinstance(outcome, BaseException):
            raise outcome
        return SimpleNamespace(output_text=outcome)

    def close(self):
        self.closed = True


def install(monkeypatch, *outcomes) -> FakeClient:
    fake = FakeClient(outcomes)
    monkeypatch.setattr(vision, "make_client", lambda api_key: fake)
    return fake


def _status_error(cls, status: int, message: str):
    request = httpx.Request("POST", "https://generativelanguage.googleapis.com/v1/interactions")
    body = {"error": {"code": status, "message": message, "status": "ERROR"}}
    return cls(f"Error code: {status} - {body}", response=httpx.Response(status, request=request), body=body)


def ai_answer(**item) -> str:
    return json.dumps(
        {
            "item": {
                "category": "wired_mouse",
                "label": "Wired optical mouse",
                "specific_model": "",
                "model_readable": False,
                "confidence": "high",
                "evidence": "Two buttons, a wheel and a cable.",
                "usb_powered_intact": True,
                **item,
            },
            "visible_components": [
                {"component_type": "scroll_wheel", "label": "Scroll wheel", "box_2d": [100, 450, 300, 550], "confidence": "high", "note": ""},
                {"component_type": "usb_cable", "label": "USB cable", "box_2d": [-20, 480, 120, 520], "confidence": "medium", "note": ""},
                {"component_type": "other", "label": "Rubber side grip", "box_2d": [400, 100, 800, 250], "confidence": "low", "note": "A soft grip on the side."},
                {"component_type": "mouse_button", "label": "Left button", "box_2d": [500, 500, 503, 600], "confidence": "high", "note": ""},
            ],
            "likely_inside": [
                {"component_type": "controller_board", "why_likely": "Duplicate of the catalog.", "confidence": "high"},
                {"component_type": "scroll_wheel", "why_likely": "Already visible.", "confidence": "high"},
                {"component_type": "li_ion_battery", "why_likely": "Some mice have one.", "confidence": "low"},
                {"component_type": "other", "why_likely": "Something.", "confidence": "low"},
            ],
            "hazards": [],
            "follow_ups": [
                {"kind": "photo", "prompt": "Take a close-up of the sticker underneath.", "reason": "To read the model."},
                {"kind": "photo", "prompt": "Take a photo of the plug end of the cable.", "reason": "To check the plug."},
                {"kind": "test", "prompt": "Click each button.", "reason": "Free-form tests aren't in-app tests."},
            ],
        }
    )


# --------------------------------------------------------------------- boxes


def test_box_2d_converts_to_normalised_xywh():
    box = vision.box_from_2d([100, 200, 300, 600])
    assert box is not None and (box.x, box.y, box.w, box.h) == (0.2, 0.1, 0.4, 0.2)


def test_box_2d_is_clamped_reordered_and_degenerate_boxes_dropped():
    clamped = vision.box_from_2d([-50, 900, 1100, 1200])
    assert clamped is not None and (clamped.x, clamped.y, clamped.w, clamped.h) == (0.9, 0.0, 0.1, 1.0)
    swapped = vision.box_from_2d([300, 600, 100, 200])
    assert swapped is not None and (swapped.x, swapped.y, swapped.w, swapped.h) == (0.2, 0.1, 0.4, 0.2)
    assert vision.box_from_2d([500, 500, 505, 900]) is None  # 0.5% tall
    assert vision.box_from_2d([1, 2, 3]) is None
    assert vision.box_from_corners(0.2, 0.2, float("nan"), 0.5) is None


# ----------------------------------------------------------------- the merge


def test_ai_answer_merges_with_catalog(monkeypatch, catalog, keyed):
    fake = install(monkeypatch, ai_answer())
    result = vision.scan_photo(JPEG, None, META)

    assert result.source == "gemini" and result.model == "primary-model" and result.warnings == []
    assert result.scan_id == META.scan_id and (result.image_width, result.image_height) == (1000, 750)
    assert result.item.category == "wired_mouse" and result.item.specific_model is None
    assert result.item.usb_powered_intact is True

    wheel, cable, grip, button = result.visible_components
    assert [c.id for c in result.visible_components] == ["c1", "c2", "c3", "c4"]
    assert wheel.box is not None and (wheel.box.x, wheel.box.y, wheel.box.w, wheel.box.h) == (0.45, 0.1, 0.1, 0.2)
    assert wheel.what_it_does == "What scroll_wheel does." and wheel.test_id == "scroll_test"
    assert cable.box is not None and cable.box.y == 0.0 and cable.box.h == 0.12
    assert grip.component_type == "other" and grip.label == "Rubber side grip"
    assert grip.what_it_does == "A soft grip on the side." and grip.why_useful == vision.OTHER_WHY and grip.test_id is None
    assert button.label == "Left button" and button.box is None  # degenerate box dropped, part kept

    assert [c.component_type for c in result.likely_inside] == [
        "scroll_encoder",
        "controller_board",
        "optical_sensor",
        "li_ion_battery",
    ]
    battery = result.likely_inside[-1]
    assert battery.label == "Lithium-ion battery" and battery.how_to_confirm == "How to check li_ion_battery."
    assert battery.confidence == "low"
    assert result.likely_inside[1].why_likely == "controller_board is common."  # catalog text wins

    assert [(f.kind, f.test_id) for f in result.follow_ups] == [("test", "scroll_test"), ("photo", None), ("photo", None)]
    assert result.follow_ups[1].prompt.startswith("Optional: take a close-up of the label")
    assert result.follow_ups[2].prompt == "Take a photo of the plug end of the cable."
    assert result.hazards == []
    assert result.pathway == "build" and result.pathway_note == "Intact and powered by USB."
    assert fake.closed


def test_readable_model_is_kept_and_label_photo_asks_dropped(monkeypatch, catalog, keyed):
    install(monkeypatch, ai_answer(specific_model="Logitech M100", model_readable=True))
    result = vision.scan_photo(JPEG, None, META)
    assert result.item.specific_model == "Logitech M100"
    assert [f.prompt for f in result.follow_ups] == [
        "Roll the wheel through the five targets.",
        "Take a photo of the plug end of the cable.",
    ]


def test_model_is_dropped_when_not_marked_readable(monkeypatch, catalog, keyed):
    install(monkeypatch, ai_answer(specific_model="Probably a Logitech", model_readable=False))
    assert vision.scan_photo(JPEG, None, META).item.specific_model is None


def test_build_item_not_shown_intact_points_to_the_test(monkeypatch, catalog, keyed):
    install(monkeypatch, ai_answer(usb_powered_intact=False))
    result = vision.scan_photo(JPEG, None, META)
    assert result.pathway == "build" and result.item.usb_powered_intact is False
    assert result.pathway_note.startswith("Intact and powered by USB. ")
    assert result.pathway_note.endswith("so the test will confirm it.")


def test_unknown_item_with_hazard_goes_to_collect(monkeypatch, catalog, keyed):
    answer = json.loads(ai_answer(category="toaster", label="Toaster"))
    answer.update(visible_components=[], likely_inside=[], follow_ups=[], hazards=[{"kind": "mains_voltage", "note": ""}])
    install(monkeypatch, json.dumps(answer))
    result = vision.scan_photo(JPEG, None, META)
    assert result.item.category == "unknown" and result.item.label == "Toaster"
    assert [(h.kind, h.note) for h in result.hazards] == [("mains_voltage", vision.HAZARD_NOTES["mains_voltage"])]
    assert result.pathway == "collect"
    # No catalog ask covers the label, and the model wasn't readable: ask for one.
    assert [f.kind for f in result.follow_ups] == ["photo"] and "label" in result.follow_ups[0].prompt


def test_catalog_hazards_dedupe_and_usb_flag_follows_catalog(monkeypatch, catalog, keyed):
    answer = json.loads(ai_answer(category="smartphone", label="Phone"))
    answer.update(
        visible_components=[{"component_type": "li_ion_battery", "label": "Battery", "box_2d": [0, 0, 500, 500], "confidence": "high", "note": ""}],
        hazards=[{"kind": "Lithium battery", "note": "AI note."}, {"kind": "sharp_glass", "note": "Cracked screen."}],
        follow_ups=[],
    )
    install(monkeypatch, json.dumps(answer))
    result = vision.scan_photo(JPEG, None, META)
    assert [(h.kind, h.note) for h in result.hazards] == [
        ("lithium_battery", "Catalog battery note."),
        ("sharp_glass", "Cracked screen."),
    ]
    assert result.item.usb_powered_intact is False  # the catalog says phones aren't USB-powered builds
    assert result.pathway == "collect" and result.pathway_note == "Take it to a battery drop-off."


def test_visible_hazardous_part_adds_its_hazard(monkeypatch, catalog, keyed):
    answer = json.loads(ai_answer(category="unknown", usb_powered_intact=True))
    answer.update(
        visible_components=[{"component_type": "li_ion_battery", "label": "Battery", "box_2d": [0, 0, 500, 500], "confidence": "high", "note": ""}],
        hazards=[],
    )
    install(monkeypatch, json.dumps(answer))
    result = vision.scan_photo(JPEG, None, META)
    assert [h.kind for h in result.hazards] == ["lithium_battery"]
    assert result.pathway == "collect"


def test_lenient_parsing_of_odd_values_and_code_fences(monkeypatch, catalog, keyed):
    odd = {
        "item": {
            "category": "Optical Mouse",  # an alias instead of the id
            "label": None,
            "specific_model": None,
            "model_readable": "false",
            "confidence": "VERY HIGH",
            "evidence": None,
            "usb_powered_intact": "true",
        },
        "visible_components": [{"component_type": "Scroll wheel", "box_2d": [1, 2, "x", 4]}, "junk"],
        "hazards": None,
    }
    install(monkeypatch, "```json\n" + json.dumps(odd) + "\n```")
    result = vision.scan_photo(JPEG, None, META)
    assert result.source == "gemini"
    assert result.item.category == "wired_mouse" and result.item.label == "Wired USB mouse"
    assert result.item.confidence == "low" and result.item.usb_powered_intact is True
    assert [(c.component_type, c.box) for c in result.visible_components] == [("scroll_wheel", None)]


def test_sample_annotations_merge(catalog):
    annotations = SampleAnnotations.model_validate(
        {
            "image": "mouse.jpg",
            "width": 1000,
            "height": 750,
            "item": {
                "category": "wired_mouse",
                "label": "Wired USB mouse",
                "specific_model": None,
                "confidence": "high",
                "evidence": "A wheel, two buttons and a USB cable.",
                "usb_powered_intact": True,
            },
            "visible_components": [
                {"component_type": "scroll_wheel", "label": "Scroll wheel", "box": {"x": 0.45, "y": 0.2, "w": 0.1, "h": 0.15}, "confidence": "high"},
                {"component_type": "usb_cable", "label": "USB cable", "box": {"x": 0.95, "y": 0.0, "w": 0.2, "h": 0.1}, "confidence": "high"},
            ],
            "notes": "Fixture.",
        }
    )
    result = vision.result_from_sample(annotations, META)
    assert result.source == "sample" and result.model is None
    wheel, cable = result.visible_components
    assert wheel.box is not None and (wheel.box.x, wheel.box.y, wheel.box.w, wheel.box.h) == (0.45, 0.2, 0.1, 0.15)
    assert cable.box is not None and cable.box.w == 0.05  # clamped at the right edge
    assert wheel.how_to_check == "How to check scroll_wheel."
    assert [c.component_type for c in result.likely_inside] == ["scroll_encoder", "controller_board", "optical_sensor"]
    assert result.pathway == "build"


def test_manual_identification_uses_catalog_template(catalog):
    base = vision.unavailable_result(META, "AI off", configured=False)
    result = vision.result_from_manual("wired_mouse", base)
    assert result.source == "manual" and result.scan_id == META.scan_id and result.warnings == []
    assert [c.component_type for c in result.visible_components] == ["scroll_wheel", "mouse_button", "usb_cable"]
    assert all(c.box is None for c in result.visible_components)
    assert [c.label for c in result.visible_components] == ["Scroll wheel", "Mouse buttons", "USB cable"]
    assert result.item.confidence == "high" and result.item.usb_powered_intact is True


# -------------------------------------------------------- the Gemini request


def test_request_shape(monkeypatch, catalog, keyed):
    fake = install(monkeypatch, ai_answer())
    vision.scan_photo(JPEG, "  my old\nmouse  ", META)
    (call,) = fake.calls
    assert call["model"] == "primary-model"
    assert 40 < call["timeout"] <= vision.DEADLINE_SECONDS
    image, text = call["input"]
    assert image == {"type": "image", "data": base64.b64encode(JPEG).decode(), "mime_type": "image/jpeg"}
    assert text["type"] == "text" and '"my old mouse"' in text["text"] and "wired_mouse: Wired USB mouse" in text["text"]
    assert call["generation_config"] == {"thinking_level": "low"}
    assert call["store"] is False
    assert "box_2d" in call["system_instruction"]
    fmt = call["response_format"]
    assert fmt["type"] == "text" and fmt["mime_type"] == "application/json"
    item_props = fmt["schema"]["properties"]["item"]["properties"]
    assert item_props["category"]["enum"] == ["wired_mouse", "smartphone", "unknown"]
    component_enum = fmt["schema"]["properties"]["visible_components"]["items"]["properties"]["component_type"]["enum"]
    assert component_enum[-1] == "other" and "scroll_wheel" in component_enum
    assert "null" not in json.dumps(fmt["schema"]) and "$ref" not in json.dumps(fmt["schema"])


# ------------------------------------------------------- fallback and failure


def test_falls_back_once_when_model_not_found(monkeypatch, catalog, keyed):
    fake = install(monkeypatch, _status_error(NotFoundError, 404, "models/primary-model is not found"), ai_answer())
    result = vision.scan_photo(JPEG, None, META)
    assert result.source == "gemini" and result.model == "fallback-model"
    assert [c["model"] for c in fake.calls] == ["primary-model", "fallback-model"]
    assert fake.closed


def test_falls_back_when_model_does_not_support_the_request(monkeypatch, catalog, keyed):
    error = _status_error(BadRequestError, 400, "This model does not support image input.")
    fake = install(monkeypatch, error, ai_answer())
    assert vision.scan_photo(JPEG, None, META).model == "fallback-model"
    assert len(fake.calls) == 2


def test_both_models_missing_names_both(monkeypatch, catalog, keyed):
    install(
        monkeypatch,
        _status_error(NotFoundError, 404, "not found"),
        _status_error(NotFoundError, 404, "not found"),
    )
    result = vision.scan_photo(JPEG, None, META)
    assert result.source == "unavailable"
    (warning,) = result.warnings
    assert '"primary-model" and "fallback-model" aren\'t available' in warning


def test_bad_key_does_not_fall_back(monkeypatch, catalog, keyed):
    fake = install(monkeypatch, _status_error(BadRequestError, 400, "API key not valid. Please pass a valid API key."))
    result = vision.scan_photo(JPEG, None, META)
    assert len(fake.calls) == 1
    assert result.source == "unavailable" and "rejected the API key" in result.warnings[0]


def test_no_fallback_when_time_budget_is_spent(monkeypatch, catalog, keyed):
    monkeypatch.setattr(vision, "DEADLINE_SECONDS", vision.MIN_FALLBACK_SECONDS - 1)
    fake = install(monkeypatch, _status_error(NotFoundError, 404, "not found"), ai_answer())
    result = vision.scan_photo(JPEG, None, META)
    assert len(fake.calls) == 1 and result.source == "unavailable"
    assert 'model "primary-model" isn\'t available' in result.warnings[0]


def test_unavailable_without_key(monkeypatch, catalog):
    settings = dataclasses.replace(get_settings(), gemini_api_key=None)
    monkeypatch.setattr(vision, "get_settings", lambda: settings)
    monkeypatch.setattr(vision, "make_client", lambda api_key: pytest.fail("must not build a client without a key"))
    result = vision.scan_photo(JPEG, None, META)
    assert result.source == "unavailable" and result.model is None
    assert result.warnings == ["AI scan is not configured: add GEMINI_API_KEY to backend/.env and restart the server."]
    assert result.item.category == "unknown" and result.item.label == "Not identified yet"
    assert result.item.confidence == "low" and result.item.evidence == "The AI scan is not set up on this computer."
    assert result.visible_components == [] and result.likely_inside == [] and result.hazards == []
    (ask,) = result.follow_ups
    assert ask.kind == "photo" and "sample scan" in ask.prompt


def test_timeout_becomes_unavailable_with_warning(monkeypatch, catalog, keyed):
    timeout = APITimeoutError(request=httpx.Request("POST", "https://example.invalid"))
    fake = install(monkeypatch, timeout, ai_answer())
    result = vision.scan_photo(JPEG, None, META)
    assert len(fake.calls) == 1  # no time left for a fallback after a timeout
    assert result.source == "unavailable" and result.scan_id == META.scan_id
    assert result.warnings == [
        "The AI scan took longer than 45 seconds and was stopped. Try again, or choose the item type yourself."
    ]
    assert result.item.evidence == "The AI scan didn't finish, so nothing was identified from this photo."


@pytest.mark.parametrize(
    ("output", "expected"),
    [
        ("Sorry, I can't help with that.", "couldn't be read"),
        ("{}", "couldn't be read"),
        ('{"item": "a mouse"}', "couldn't be read"),
        ("", "gave no answer"),
        (None, "gave no answer"),
    ],
)
def test_garbage_answers_become_unavailable(monkeypatch, catalog, keyed, output, expected):
    install(monkeypatch, output)
    result = vision.scan_photo(JPEG, None, META)
    assert result.source == "unavailable"
    assert expected in result.warnings[0]


def test_unexpected_error_never_raises(monkeypatch, catalog, keyed):
    install(monkeypatch, RuntimeError("boom"))
    result = vision.scan_photo(JPEG, None, META)
    assert result.source == "unavailable" and "failed unexpectedly" in result.warnings[0]


def test_real_sdk_offline_with_fallback(monkeypatch, catalog, keyed):
    """Drive the installed google-genai SDK against a mock transport: wire format, no SDK retries."""
    seen: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        seen.append(body)
        if body["model"] == "primary-model":
            return httpx.Response(503, json={"error": {"code": 503, "message": "Overloaded", "status": "UNAVAILABLE"}})
        steps = [{"type": "model_output", "content": [{"type": "text", "text": ai_answer()}]}]
        return httpx.Response(200, json={"id": "int-1", "status": "completed", "model": body["model"], "steps": steps})

    real_make_client = vision.make_client
    monkeypatch.setattr(
        vision,
        "make_client",
        lambda api_key: real_make_client(api_key, httpx_client=httpx.Client(transport=httpx.MockTransport(handler))),
    )
    report, model = vision.analyze(JPEG, None)
    assert model == "fallback-model" and report.item.category == "wired_mouse"
    assert [b["model"] for b in seen] == ["primary-model", "fallback-model"]  # the 503 was not retried by the SDK
    body = seen[-1]
    assert body["response_format"]["schema"]["required"][0] == "item"
    assert body["generation_config"] == {"thinking_level": "low"} and body["store"] is False
    content = body["input"][0]["content"]
    assert [c["type"] for c in content] == ["image", "text"]
    assert base64.b64decode(content[0]["data"]) == JPEG
