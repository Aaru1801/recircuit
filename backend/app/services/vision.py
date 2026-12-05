"""Photo scan with Gemini, merged with the curated catalog into a ScanResult.

All four ways of getting a ScanResult share one merge: a Gemini reading of the photo
(source "gemini"), the hand-annotated sample (source "sample"), the user picking the
item type (source "manual") and, when the AI can't run, an "unavailable" result that
carries a plain-language warning instead of an HTTP error.
"""

from __future__ import annotations

import base64
import logging
import math
import re
import time
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from typing import Annotated, Any, Literal

from google import genai
from google.genai import types as genai_types
from google.genai._interactions import (
    APIConnectionError,
    APIStatusError,
    APITimeoutError,
    AuthenticationError,
    BadRequestError,
    NotFoundError,
    PermissionDeniedError,
    RateLimitError,
)
from pydantic import BaseModel, BeforeValidator, ConfigDict, ValidationError

from ..catalog import Catalog, ItemInfo, get_catalog
from ..config import Settings, get_settings
from ..models import (
    Box,
    Confidence,
    FollowUp,
    Hazard,
    ItemIdentification,
    LikelyComponent,
    ScanResult,
    VisibleComponent,
)
from .scan_store import SampleAnnotations

log = logging.getLogger(__name__)

DEADLINE_SECONDS = 45.0  # whole scan, including a fallback-model attempt
MIN_FALLBACK_SECONDS = 8.0  # don't start the fallback model with less time than this left
MIN_BOX_SIDE = 0.01  # boxes thinner than 1% of the photo are dropped
MAX_VISIBLE = 12
MAX_TEXT = 400

NOT_CONFIGURED_WARNING = (
    "AI scan is not configured: add GEMINI_API_KEY to backend/.env and restart the server."
)
BASE_HAZARD_KINDS = ("lithium_battery", "swollen_battery", "mains_voltage", "crt", "sharp_glass")
HAZARD_NOTES = {
    "lithium_battery": "It has a lithium battery. Don't puncture, bend or open it. Take it to a battery drop-off.",
    "swollen_battery": "The battery looks swollen. Don't charge it or press on it. Take it to a battery drop-off soon.",
    "mains_voltage": "It runs on mains power. Parts inside can hold a dangerous charge even when unplugged, so don't open it.",
    "crt": "CRT screens hold high voltage and leaded glass. Never open one. Take it to an e-waste depot.",
    "sharp_glass": "There is broken or sharp glass. Wear gloves and don't take it apart.",
}
OTHER_WHAT = "A part that isn't in the ReCircuit parts list yet."
OTHER_WHY = "It might still be useful. A repair café or makerspace can help you tell."
OTHER_HOW = "Look it over for damage. There is no in-app test for this part yet."

SYSTEM_INSTRUCTION = """\
You look at one photo of an old electronic item for ReCircuit, an app that helps people \
reuse working parts from discarded electronics.

Rules:
- Identify only what the photo supports. If you can't tell what the item is, use category \
"unknown" and say why in evidence.
- specific_model: give a brand or model only when a label, logo or marking showing it is \
legible in the photo. Otherwise use "" and set model_readable to false. Never guess a brand \
or model from the item's shape or colour.
- visible_components: list only parts you can actually see in this photo, each with a tight \
box_2d around just that part: [ymin, xmin, ymax, xmax] as integers from 0 to 1000, relative \
to the whole image. Parts hidden inside the case belong in likely_inside, not here.
- Use the closest component_type from the list. Use "other" when none fits and describe the \
part in note.
- likely_inside: parts this kind of item almost always contains that the photo doesn't show.
- usb_powered_intact: true only if the item runs from a USB port alone (no mains plug, no \
battery needed) and looks intact.
- hazards: flag lithium batteries (lithium_battery), swollen batteries (swollen_battery), \
mains voltage or power supplies (mains_voltage), CRT tubes (crt) and broken or sharp glass \
(sharp_glass). Use [] when there are none.
- follow_ups: ask for a specific photo (kind "photo") only when it would settle a real \
uncertainty, for example a close-up of the label when the model isn't readable, or a check \
(kind "test") when only a working test can tell.
- Write labels, evidence, notes and prompts in plain, short English for a non-expert, in \
sentence case, addressing the person as "you"."""


class VisionError(Exception):
    """The AI scan failed; the message is the plain-language warning shown to the user."""


@dataclass(frozen=True)
class ScanMeta:
    """Everything about a scan that isn't about what the photo shows."""

    scan_id: str
    image_url: str
    image_width: int
    image_height: int
    created_at: str


# ------------------------------------------------------- Gemini response schema


def _text(value: Any) -> str:
    return "" if value is None else str(value).strip()


def _flag(value: Any) -> bool:
    if isinstance(value, str):
        return value.strip().lower() in {"true", "yes", "1"}
    return bool(value)


def _dicts(value: Any) -> list[Any]:
    return [entry for entry in value if isinstance(entry, dict)] if isinstance(value, list) else []


def _numbers(value: Any) -> list[float]:
    if not isinstance(value, list):
        return []
    if not all(isinstance(v, int | float) and not isinstance(v, bool) and math.isfinite(v) for v in value):
        return []
    return [float(v) for v in value]


# Lenient field types: one odd value from the model shouldn't throw away the whole scan.
Text = Annotated[str, BeforeValidator(_text)]
Flag = Annotated[bool, BeforeValidator(_flag)]


class _AiModel(BaseModel):
    model_config = ConfigDict(extra="ignore")


class AiItem(_AiModel):
    category: Text = "unknown"
    label: Text = ""
    specific_model: Text = ""
    model_readable: Flag = False
    confidence: Text = "low"
    evidence: Text = ""
    usb_powered_intact: Flag = False


class AiVisibleComponent(_AiModel):
    component_type: Text = "other"
    label: Text = ""
    box_2d: Annotated[list[float], BeforeValidator(_numbers)] = []
    confidence: Text = "low"
    note: Text = ""


class AiLikelyComponent(_AiModel):
    component_type: Text = ""
    why_likely: Text = ""
    confidence: Text = "medium"


class AiHazard(_AiModel):
    kind: Text = ""
    note: Text = ""


class AiFollowUp(_AiModel):
    kind: Text = "photo"
    prompt: Text = ""
    reason: Text = ""


class AiScan(_AiModel):
    """What Gemini returns (see ``response_schema``)."""

    item: AiItem
    visible_components: Annotated[list[AiVisibleComponent], BeforeValidator(_dicts)] = []
    likely_inside: Annotated[list[AiLikelyComponent], BeforeValidator(_dicts)] = []
    hazards: Annotated[list[AiHazard], BeforeValidator(_dicts)] = []
    follow_ups: Annotated[list[AiFollowUp], BeforeValidator(_dicts)] = []


def _hazard_kinds(catalog: Catalog) -> list[str]:
    kinds = list(BASE_HAZARD_KINDS)
    extra = [h.kind for item in catalog.items.values() for h in item.hazards]
    extra += [c.hazard for c in catalog.components.values() if c.hazard]
    for kind in extra:
        if kind not in kinds:
            kinds.append(kind)
    return [*kinds, "other"]


def response_schema(catalog: Catalog) -> dict[str, Any]:
    """JSON schema for Gemini's structured output. Kept flat: no refs, no nulls, no oneOf."""
    item_ids = [i for i in catalog.items if i != "unknown"] + ["unknown"]
    component_ids = [c for c in catalog.components if c != "other"] + ["other"]
    confidence = {
        "type": "string",
        "enum": ["high", "medium", "low"],
        "description": "high: clearly visible or legible; medium: likely; low: a guess.",
    }
    component_type = {"type": "string", "enum": component_ids}
    return {
        "type": "object",
        "properties": {
            "item": {
                "type": "object",
                "properties": {
                    "category": {"type": "string", "enum": item_ids},
                    "label": {"type": "string", "description": "Plain name, e.g. 'Wired optical mouse'."},
                    "specific_model": {
                        "type": "string",
                        "description": "Brand and model exactly as printed on a legible label, or '' if none is readable.",
                    },
                    "model_readable": {"type": "boolean"},
                    "confidence": confidence,
                    "evidence": {"type": "string", "description": "What in the photo supports the identification."},
                    "usb_powered_intact": {"type": "boolean"},
                },
                "required": [
                    "category",
                    "label",
                    "specific_model",
                    "model_readable",
                    "confidence",
                    "evidence",
                    "usb_powered_intact",
                ],
            },
            "visible_components": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "component_type": component_type,
                        "label": {"type": "string"},
                        "box_2d": {
                            "type": "array",
                            "items": {"type": "integer"},
                            "description": "[ymin, xmin, ymax, xmax], each 0-1000.",
                        },
                        "confidence": confidence,
                        "note": {"type": "string", "description": "What the part is, mainly for 'other'."},
                    },
                    "required": ["component_type", "label", "box_2d", "confidence", "note"],
                },
            },
            "likely_inside": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "component_type": component_type,
                        "why_likely": {"type": "string"},
                        "confidence": confidence,
                    },
                    "required": ["component_type", "why_likely", "confidence"],
                },
            },
            "hazards": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "kind": {"type": "string", "enum": _hazard_kinds(catalog)},
                        "note": {"type": "string"},
                    },
                    "required": ["kind", "note"],
                },
            },
            "follow_ups": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "kind": {"type": "string", "enum": ["photo", "test"]},
                        "prompt": {"type": "string"},
                        "reason": {"type": "string"},
                    },
                    "required": ["kind", "prompt", "reason"],
                },
            },
        },
        "required": ["item", "visible_components", "likely_inside", "hazards", "follow_ups"],
    }


def _user_prompt(hint: str | None, catalog: Catalog) -> str:
    items = "; ".join(f"{i.id}: {i.label}" for i in catalog.items.values())
    components = "; ".join(f"{c.id}: {c.label}" for c in catalog.components.values() if c.id != "other")
    lines = [
        "Identify the electronic item in this photo and the parts of it you can see.",
        f"Item categories (id: name): {items}; unknown: none of these, or you can't tell.",
        f"Component types (id: name): {components}; other: a part not in this list.",
    ]
    clean_hint = " ".join(_text(hint).split())[:200]
    if clean_hint:
        lines.append(f'The person says the item is: "{clean_hint}". Treat that as a hint, not a fact.')
    return "\n".join(lines)


# -------------------------------------------------------------- Gemini call


def make_client(api_key: str, httpx_client: Any = None) -> Any:
    """A google-genai client. SDK retries are off: ``analyze`` owns the time budget and the fallback.

    ``httpx_client`` lets tests plug in an offline transport.
    """
    return genai.Client(
        api_key=api_key,
        http_options=genai_types.HttpOptions(
            retry_options=genai_types.HttpRetryOptions(attempts=1), httpx_client=httpx_client
        ),
    )


def analyze(jpeg: bytes, hint: str | None, settings: Settings | None = None) -> tuple[AiScan, str]:
    """Ask Gemini what the photo shows. Returns the parsed answer and the model that gave it.

    Raises VisionError with a user-facing message on any failure, including a missing key.
    """
    settings = settings or get_settings()
    if not settings.gemini_api_key:
        raise VisionError(NOT_CONFIGURED_WARNING)
    catalog = get_catalog()
    request = {
        "input": [
            {"type": "image", "data": base64.b64encode(jpeg).decode("ascii"), "mime_type": "image/jpeg"},
            {"type": "text", "text": _user_prompt(hint, catalog)},
        ],
        "system_instruction": SYSTEM_INSTRUCTION,
        "response_format": {"type": "text", "mime_type": "application/json", "schema": response_schema(catalog)},
        "generation_config": {"thinking_level": "low"},
        "store": False,  # the photo is not kept on Google's side for later retrieval
    }
    models = [settings.gemini_model]
    if settings.gemini_fallback_model and settings.gemini_fallback_model != settings.gemini_model:
        models.append(settings.gemini_fallback_model)

    deadline = time.monotonic() + DEADLINE_SECONDS
    unavailable_models: list[str] = []
    client = make_client(settings.gemini_api_key)
    try:
        for attempt, model in enumerate(models):
            try:
                interaction = client.interactions.create(
                    model=model, timeout=deadline - time.monotonic(), **request
                )
            except Exception as exc:
                if _is_model_problem(exc):
                    unavailable_models.append(model)
                can_fall_back = attempt + 1 < len(models) and _worth_fallback(exc)
                if can_fall_back and deadline - time.monotonic() >= MIN_FALLBACK_SECONDS:
                    log.warning("Gemini model %s failed (%s); trying %s", model, exc, models[attempt + 1])
                    continue
                log.warning("Gemini scan failed with model %s", model, exc_info=True)
                raise VisionError(_warning_for(exc, unavailable_models)) from exc
            return _parse(getattr(interaction, "output_text", None)), model
    finally:
        close = getattr(client, "close", None)
        if callable(close):
            close()
    raise VisionError("The AI scan failed unexpectedly. Try again, or choose the item type yourself.")


def _parse(output_text: str | None) -> AiScan:
    text = (output_text or "").strip()
    if not text:
        raise VisionError("The AI gave no answer for this photo. Try again with a clear, well-lit photo.")
    fenced = re.fullmatch(r"```(?:json)?\s*(.*?)\s*```", text, flags=re.DOTALL)
    if fenced:
        text = fenced.group(1)
    try:
        return AiScan.model_validate_json(text)
    except ValidationError as exc:
        log.warning("Unreadable Gemini answer: %.300s", text)
        raise VisionError("The AI's answer couldn't be read, so nothing was identified. Try again.") from exc


def _error_message(exc: Exception) -> str:
    body = getattr(exc, "body", None)
    if isinstance(body, dict) and isinstance(body.get("error"), dict):
        message = body["error"].get("message")
        if isinstance(message, str) and message.strip():
            return message.strip()
    return str(exc)


def _is_key_problem(exc: Exception) -> bool:
    if isinstance(exc, AuthenticationError):
        return True
    return isinstance(exc, BadRequestError | PermissionDeniedError) and "api key" in _error_message(exc).lower()


def _is_model_problem(exc: Exception) -> bool:
    if isinstance(exc, NotFoundError):
        return True
    if isinstance(exc, BadRequestError | PermissionDeniedError) and not _is_key_problem(exc):
        message = _error_message(exc).lower()
        return "model" in message and any(
            word in message for word in ("not found", "not supported", "unsupported", "does not support", "access")
        )
    return False


def _worth_fallback(exc: Exception) -> bool:
    # Besides a missing/unsupported model, a busy or rate-limited model is worth one try elsewhere.
    if _is_model_problem(exc) or isinstance(exc, RateLimitError):
        return True
    return isinstance(exc, APIStatusError) and (exc.status_code or 0) >= 500


def _warning_for(exc: Exception, tried: Sequence[str]) -> str:
    if isinstance(exc, APITimeoutError):
        return (
            f"The AI scan took longer than {DEADLINE_SECONDS:.0f} seconds and was stopped. "
            "Try again, or choose the item type yourself."
        )
    if isinstance(exc, APIConnectionError):
        return "Couldn't reach Gemini. Check your internet connection and try again."
    if _is_key_problem(exc):
        return "Gemini rejected the API key. Check GEMINI_API_KEY in backend/.env and restart the server."
    if _is_model_problem(exc):
        names = " and ".join(f'"{m}"' for m in tried)
        subject = f"The Gemini models {names} aren't" if len(tried) > 1 else f"The Gemini model {names} isn't"
        return (
            f"{subject} available for this API key. "
            "Set GEMINI_MODEL in backend/.env to a model you can use and restart the server."
        )
    if isinstance(exc, RateLimitError):
        return "Gemini's rate limit or quota was reached. Wait a minute and try again."
    if isinstance(exc, APIStatusError):
        if (exc.status_code or 0) >= 500:
            return "Gemini had a temporary problem. Try again in a moment."
        return f"Gemini refused the request: {_clip(_error_message(exc), 200)}"
    return "The AI scan failed unexpectedly. Try again, or choose the item type yourself."


# ---------------------------------------------------------------- entry points


def scan_photo(jpeg: bytes, hint: str | None, meta: ScanMeta, settings: Settings | None = None) -> ScanResult:
    """Scan an uploaded photo. Never raises: AI problems come back as source "unavailable"."""
    settings = settings or get_settings()
    if not settings.gemini_api_key:
        return unavailable_result(meta, NOT_CONFIGURED_WARNING, configured=False)
    try:
        report, model = analyze(jpeg, hint, settings)
        return result_from_ai(report, model, meta)
    except VisionError as exc:
        return unavailable_result(meta, str(exc), configured=True)
    except Exception:
        log.exception("Unexpected error while scanning %s", meta.scan_id)
        return unavailable_result(
            meta, "The AI scan failed unexpectedly. Try again, or choose the item type yourself.", configured=True
        )


def unavailable_result(meta: ScanMeta, warning: str, *, configured: bool) -> ScanResult:
    if configured:
        evidence = "The AI scan didn't finish, so nothing was identified from this photo."
        prompt = "Try the scan again, choose what the item is from the list, or use the sample scan."
    else:
        evidence = "The AI scan is not set up on this computer."
        prompt = "Choose what the item is from the list, or use the sample scan."
    return ScanResult(
        scan_id=meta.scan_id,
        source="unavailable",
        model=None,
        image_url=meta.image_url,
        image_width=meta.image_width,
        image_height=meta.image_height,
        created_at=meta.created_at,
        item=ItemIdentification(
            category="unknown",
            label="Not identified yet",
            specific_model=None,
            confidence="low",
            evidence=evidence,
            usb_powered_intact=False,
        ),
        visible_components=[],
        likely_inside=[],
        follow_ups=[
            FollowUp(
                kind="photo",
                prompt=prompt,
                reason="ReCircuit needs to know what the item is before it can show its parts.",
            )
        ],
        hazards=[],
        pathway="collect",
        pathway_note="Choose what the item is, and ReCircuit will tell you whether you can build with it.",
        warnings=[warning],
    )


def result_from_ai(report: AiScan, model: str, meta: ScanMeta) -> ScanResult:
    catalog = get_catalog()
    category = _match_item(report.item.category, catalog)
    info = catalog.item(category)
    specific = _clip(report.item.specific_model) if report.item.model_readable else ""
    item = ItemIdentification(
        category=category,
        label=_clip(report.item.label, 120) or (info.label if info else "Unidentified item"),
        specific_model=specific or None,
        confidence=_confidence(report.item.confidence),
        evidence=_clip(report.item.evidence) or "The AI didn't say what it based this on.",
        usb_powered_intact=report.item.usb_powered_intact and (info.usb_powered if info else True),
    )
    visible = _visible_components(
        (
            (_match_component(c.component_type, catalog), c.label, box_from_2d(c.box_2d), c.confidence, c.note)
            for c in report.visible_components[:MAX_VISIBLE]
        ),
        catalog,
    )
    photo_asks = [
        FollowUp(kind="photo", prompt=_clip(f.prompt), reason=_clip(f.reason) or "It would make the scan more certain.")
        for f in report.follow_ups
        if f.kind == "photo" and f.prompt
    ]
    hazards = [Hazard(kind=h.kind, note=_clip(h.note)) for h in report.hazards if h.kind]
    return _assemble(
        meta,
        source="gemini",
        model=model,
        item=item,
        visible=visible,
        catalog=catalog,
        extra_likely=report.likely_inside,
        extra_follow_ups=photo_asks,
        extra_hazards=hazards,
    )


def result_from_sample(annotations: SampleAnnotations, meta: ScanMeta) -> ScanResult:
    catalog = get_catalog()
    category = _match_item(annotations.item.category, catalog)
    info = catalog.item(category)
    item = ItemIdentification(
        category=category,
        label=annotations.item.label,
        specific_model=annotations.item.specific_model or None,
        confidence=annotations.item.confidence,
        evidence=annotations.item.evidence,
        usb_powered_intact=annotations.item.usb_powered_intact and (info.usb_powered if info else True),
    )
    visible = _visible_components(
        (
            (
                _match_component(c.component_type, catalog),
                c.label,
                box_from_corners(c.box.x, c.box.y, c.box.x + c.box.w, c.box.y + c.box.h) if c.box else None,
                c.confidence,
                "",
            )
            for c in annotations.visible_components
        ),
        catalog,
    )
    return _assemble(meta, source="sample", model=None, item=item, visible=visible, catalog=catalog)


def result_from_manual(category: str, base: ScanResult) -> ScanResult:
    """The user says what the item is: the catalog template for that type, without boxes."""
    catalog = get_catalog()
    info = catalog.item(category)
    if info is None:
        raise ValueError(f"Unknown item type: {category}")
    item = ItemIdentification(
        category=category,
        label=info.label,
        specific_model=base.item.specific_model,  # a model read off the label still holds
        confidence="high",
        evidence="You chose this item type.",
        usb_powered_intact=info.usb_powered,
    )
    visible = _visible_components(((cid, "", None, "medium", "") for cid in info.visible_components), catalog)
    meta = ScanMeta(
        scan_id=base.scan_id,
        image_url=base.image_url,
        image_width=base.image_width,
        image_height=base.image_height,
        created_at=base.created_at,
    )
    return _assemble(meta, source="manual", model=None, item=item, visible=visible, catalog=catalog)


# ------------------------------------------------------------------ the merge


def box_from_2d(values: Sequence[float]) -> Box | None:
    """Gemini's [ymin, xmin, ymax, xmax] on a 0-1000 grid -> a normalised Box (or None)."""
    if len(values) != 4:
        return None
    ymin, xmin, ymax, xmax = (v / 1000 for v in values)
    return box_from_corners(xmin, ymin, xmax, ymax)


def box_from_corners(x0: float, y0: float, x1: float, y1: float) -> Box | None:
    """Clamp corners into the photo; None when the box is degenerate (a side under 1%)."""
    if not all(math.isfinite(v) for v in (x0, y0, x1, y1)):
        return None
    left, right = sorted(min(max(v, 0.0), 1.0) for v in (x0, x1))
    top, bottom = sorted(min(max(v, 0.0), 1.0) for v in (y0, y1))
    if right - left < MIN_BOX_SIDE or bottom - top < MIN_BOX_SIDE:
        return None
    return Box(x=round(left, 4), y=round(top, 4), w=round(right - left, 4), h=round(bottom - top, 4))


def _assemble(
    meta: ScanMeta,
    *,
    source: Literal["gemini", "sample", "manual"],
    model: str | None,
    item: ItemIdentification,
    visible: list[VisibleComponent],
    catalog: Catalog,
    extra_likely: Iterable[AiLikelyComponent] = (),
    extra_follow_ups: Iterable[FollowUp] = (),
    extra_hazards: Iterable[Hazard] = (),
) -> ScanResult:
    info = catalog.item(item.category)
    hazards = _hazards(info, extra_hazards, visible, catalog)
    pathway, pathway_note = _pathway(info, hazards, item, from_photo=source == "gemini")
    return ScanResult(
        scan_id=meta.scan_id,
        source=source,
        model=model,
        image_url=meta.image_url,
        image_width=meta.image_width,
        image_height=meta.image_height,
        created_at=meta.created_at,
        item=item,
        visible_components=visible,
        likely_inside=_likely_inside(info, extra_likely, visible, catalog),
        follow_ups=_follow_ups(info, extra_follow_ups, item),
        hazards=hazards,
        pathway=pathway,
        pathway_note=pathway_note,
        warnings=[],
    )


def _visible_components(
    entries: Iterable[tuple[str, str, Box | None, str, str]], catalog: Catalog
) -> list[VisibleComponent]:
    """(component_type, label, box, confidence, note) -> VisibleComponents with catalog text."""
    other = catalog.component("other")
    out: list[VisibleComponent] = []
    for index, (component_type, label, box, confidence, note) in enumerate(entries, start=1):
        info = catalog.component(component_type)
        if info is None or component_type == "other":
            component_type = "other"
            what = _clip(note) or (other.what_it_does if other else OTHER_WHAT)
            why = other.why_useful if other else OTHER_WHY
            how = other.how_to_check if other else OTHER_HOW
            test_id = other.test_id if other else None
            fallback_label = "Unlisted part"
        else:
            what, why, how, test_id, fallback_label = (
                info.what_it_does,
                info.why_useful,
                info.how_to_check,
                info.test_id,
                info.label,
            )
        out.append(
            VisibleComponent(
                id=f"c{index}",
                component_type=component_type,
                label=_clip(label, 120) or fallback_label,
                box=box,
                confidence=_confidence(confidence),
                what_it_does=what,
                why_useful=why,
                how_to_check=how,
                test_id=test_id,
            )
        )
    return out


def _likely_inside(
    info: ItemInfo | None,
    extras: Iterable[AiLikelyComponent],
    visible: list[VisibleComponent],
    catalog: Catalog,
) -> list[LikelyComponent]:
    seen = {v.component_type for v in visible}
    out: list[LikelyComponent] = []
    for spec in info.likely_inside if info else []:
        if spec.component_type in seen:
            continue
        seen.add(spec.component_type)
        component = catalog.component(spec.component_type)
        out.append(
            LikelyComponent(
                component_type=spec.component_type,
                label=component.label if component else spec.component_type.replace("_", " ").capitalize(),
                why_likely=spec.why_likely,
                how_to_confirm=spec.how_to_confirm,
                confidence=spec.confidence,
            )
        )
    for extra in extras:
        component_type = _match_component(extra.component_type, catalog)
        component = catalog.component(component_type)
        if component is None or component_type == "other" or component_type in seen:
            continue  # without a catalog entry there's nothing reliable to say about it
        seen.add(component_type)
        out.append(
            LikelyComponent(
                component_type=component_type,
                label=component.label,
                why_likely=_clip(extra.why_likely) or "Items like this usually have one.",
                how_to_confirm=component.how_to_check,
                confidence=_confidence(extra.confidence),
            )
        )
    return out


_LABEL_ASK = re.compile(r"\b(label|sticker|model|marking|serial)\b", re.IGNORECASE)


def _follow_ups(info: ItemInfo | None, extras: Iterable[FollowUp], item: ItemIdentification) -> list[FollowUp]:
    catalog_asks = sorted(info.follow_ups if info else [], key=lambda f: f.kind != "test")  # tests first
    candidates = [*catalog_asks, *extras]
    if not item.specific_model and not any(f.kind == "photo" and _LABEL_ASK.search(f.prompt) for f in candidates):
        candidates.append(
            FollowUp(
                kind="photo",
                prompt="Optional: take a close-up of any label or sticker on the item.",
                reason="The brand and model let ReCircuit identify it exactly.",
            )
        )
    out: list[FollowUp] = []
    seen: set[tuple[str, str]] = set()
    for ask in candidates:
        is_label_ask = ask.kind == "photo" and bool(_LABEL_ASK.search(ask.prompt))
        if is_label_ask and item.specific_model:
            continue  # the model is already known
        if ask.kind == "test" and ask.test_id:
            key = ("test", ask.test_id)
        elif is_label_ask:
            key = ("photo", "label")
        else:
            key = (ask.kind, " ".join(ask.prompt.lower().split()))
        if key in seen:
            continue
        seen.add(key)
        out.append(ask)
    return out


def _hazards(
    info: ItemInfo | None, extras: Iterable[Hazard], visible: list[VisibleComponent], catalog: Catalog
) -> list[Hazard]:
    out: list[Hazard] = []
    seen: set[str] = set()

    def add(kind: str, note: str) -> None:
        slug = _slugify(kind)
        if not slug:
            return
        key = slug if slug != "other" else f"other:{note.lower()}"
        if key in seen:
            return
        seen.add(key)
        out.append(Hazard(kind=slug, note=note or HAZARD_NOTES.get(slug, "Handle it with care and don't open it.")))

    for hazard in info.hazards if info else []:
        add(hazard.kind, hazard.note)
    for hazard in extras:
        add(hazard.kind, hazard.note)
    for component in visible:
        part = catalog.component(component.component_type)
        if part and part.hazard:
            add(part.hazard, "")
    return out


def _pathway(
    info: ItemInfo | None, hazards: list[Hazard], item: ItemIdentification, *, from_photo: bool
) -> tuple[Literal["build", "collect"], str]:
    if info:
        note = info.pathway_note
        if from_photo and info.pathway == "build" and not item.usb_powered_intact:
            note += " The photo doesn't show that it's intact and USB-powered, so the test will confirm it."
        return info.pathway, note
    if hazards:
        return "collect", "It has parts that aren't safe to open at home, so take it to an e-waste drop-off instead."
    if item.usb_powered_intact:
        return "build", "It looks intact and runs from a USB port, so you may be able to reuse it without opening it."
    return (
        "collect",
        "It isn't an intact USB-powered device, so it's outside what ReCircuit can build with for now. "
        "Drop it off for reuse or recycling.",
    )


# ------------------------------------------------------------------- helpers


def _clip(value: str | None, limit: int = MAX_TEXT) -> str:
    text = " ".join((value or "").split())
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def _confidence(value: str) -> Confidence:
    lowered = value.strip().lower()
    if lowered == "high":
        return "high"
    if lowered == "medium":
        return "medium"
    return "low"


def _slugify(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", value.strip().lower()).strip("_")


def _match_item(value: str, catalog: Catalog) -> str:
    """A catalog item id for what the AI (or the sample) said, or "unknown"."""
    if catalog.item(value):
        return value
    slug = _slugify(value)
    if catalog.item(slug):
        return slug
    for item in catalog.items.values():
        if slug in {_slugify(item.label), *(_slugify(a) for a in item.aliases)}:
            return item.id
    return "unknown"


def _match_component(value: str, catalog: Catalog) -> str:
    """A catalog component id, or "other"."""
    if catalog.component(value):
        return value
    slug = _slugify(value)
    if catalog.component(slug):
        return slug
    for component in catalog.components.values():
        if slug == _slugify(component.label):
            return component.id
    return "other"
