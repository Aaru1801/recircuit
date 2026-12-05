"""Scan routes: upload intake, storage, the image endpoint, the sample scan and identify.

Uses the real catalog (wired_mouse is foundation data) and never the real Gemini API.
"""

import dataclasses
import io
import json
from types import SimpleNamespace

import pytest
from PIL import Image

from app.catalog import get_catalog
from app.config import get_settings
from app.services import scan_store, vision

NOT_CONFIGURED = "AI scan is not configured: add GEMINI_API_KEY to backend/.env and restart the server."


def _image_bytes(size=(64, 48), fmt="PNG", color=(30, 120, 200), exif_orientation=None) -> bytes:
    image = Image.new("RGB", size, color)
    buffer = io.BytesIO()
    if exif_orientation is None:
        image.save(buffer, format=fmt)
    else:
        exif = Image.Exif()
        exif[0x0112] = exif_orientation  # Orientation
        image.save(buffer, format=fmt, exif=exif)
    return buffer.getvalue()


def _upload(client, data: bytes, name="photo.png", mime="image/png", **form):
    return client.post("/api/scan", files={"image": (name, data, mime)}, data=form)


def _stored_size(client, image_url: str) -> tuple[int, int]:
    response = client.get(image_url)
    assert response.status_code == 200
    assert response.headers["content-type"] == "image/jpeg"
    with Image.open(io.BytesIO(response.content)) as image:
        assert image.format == "JPEG"
        return image.size


@pytest.fixture()
def fake_gemini(monkeypatch):
    """A configured key and a fake client that answers with one wired-mouse reading."""
    settings = dataclasses.replace(get_settings(), gemini_api_key="test-key", gemini_model="primary-model")
    monkeypatch.setattr(vision, "get_settings", lambda: settings)
    calls: list[dict] = []
    answer = {
        "item": {
            "category": "wired_mouse",
            "label": "Wired optical mouse",
            "specific_model": "",
            "model_readable": False,
            "confidence": "high",
            "evidence": "A wheel, two buttons and a USB cable.",
            "usb_powered_intact": True,
        },
        "visible_components": [
            {"component_type": "scroll_wheel", "label": "Scroll wheel", "box_2d": [100, 450, 300, 550], "confidence": "high", "note": ""},
            {"component_type": "usb_cable", "label": "USB cable", "box_2d": [0, 480, 120, 520], "confidence": "medium", "note": ""},
        ],
        "likely_inside": [],
        "hazards": [],
        "follow_ups": [],
    }
    reply = SimpleNamespace(output_text=json.dumps(answer))

    def create(**kwargs):
        calls.append(kwargs)
        return reply

    monkeypatch.setattr(vision, "make_client", lambda api_key: SimpleNamespace(interactions=SimpleNamespace(create=create)))
    return SimpleNamespace(calls=calls, reply=reply)


# ------------------------------------------------------------------ uploads


def test_upload_without_key_is_unavailable_and_stored(client):
    response = _upload(client, _image_bytes((64, 48)))
    assert response.status_code == 200
    body = response.json()
    assert body["source"] == "unavailable" and body["model"] is None
    assert body["warnings"] == [NOT_CONFIGURED]
    assert body["item"] == {
        "category": "unknown",
        "label": "Not identified yet",
        "specific_model": None,
        "confidence": "low",
        "evidence": "The AI scan is not set up on this computer.",
        "usb_powered_intact": False,
    }
    assert body["visible_components"] == [] and len(body["follow_ups"]) == 1
    assert len(body["scan_id"]) == 12 and body["image_url"] == f"/api/scan/{body['scan_id']}/image"
    assert (body["image_width"], body["image_height"]) == (64, 48)
    assert _stored_size(client, body["image_url"]) == (64, 48)
    assert client.get(f"/api/scan/{body['scan_id']}").json() == body


def test_text_file_is_rejected_with_415(client):
    response = _upload(client, b"just some notes", name="notes.txt", mime="text/plain")
    assert response.status_code == 415
    assert response.json() == {"detail": "Couldn't read that image. Use a JPG or PNG photo."}


def test_empty_file_is_rejected_with_415(client):
    assert _upload(client, b"", name="empty.jpg", mime="image/jpeg").status_code == 415


def test_oversized_upload_is_rejected_with_413(client):
    response = _upload(client, b"\xff" * (scan_store.MAX_UPLOAD_BYTES + 1), name="huge.jpg", mime="image/jpeg")
    assert response.status_code == 413
    assert response.json() == {"detail": "That photo is too large. Use one under 15 MB."}


def test_exif_orientation_is_applied(client):
    # Raw pixels 80x40 with a red top-left block; orientation 6 means "rotate 90° clockwise to view".
    raw = Image.new("RGB", (80, 40), (0, 0, 255))
    raw.paste((255, 0, 0), (0, 0, 20, 20))
    exif = Image.Exif()
    exif[0x0112] = 6
    buffer = io.BytesIO()
    raw.save(buffer, format="JPEG", quality=95, exif=exif)

    body = _upload(client, buffer.getvalue(), name="phone.jpg", mime="image/jpeg").json()
    assert (body["image_width"], body["image_height"]) == (40, 80)
    stored = client.get(body["image_url"]).content
    with Image.open(io.BytesIO(stored)) as image:
        assert image.size == (40, 80)
        assert image.getexif().get(0x0112) is None  # metadata is stripped
        red, _, blue = image.convert("RGB").getpixel((35, 5))  # raw top-left is now top-right
        assert red > 200 and blue < 60
        red, _, blue = image.convert("RGB").getpixel((5, 5))
        assert blue > 200 and red < 60


def test_large_photo_is_downscaled_and_transparency_flattened(client):
    big = Image.new("RGBA", (3200, 2000), (0, 0, 0, 0))
    buffer = io.BytesIO()
    big.save(buffer, format="PNG")
    body = _upload(client, buffer.getvalue()).json()
    assert (body["image_width"], body["image_height"]) == (1600, 1000)
    stored = client.get(body["image_url"]).content
    with Image.open(io.BytesIO(stored)) as image:
        assert image.size == (1600, 1000)
        assert min(image.convert("RGB").getpixel((800, 500))) > 240  # transparent -> white, not black


def test_upload_with_ai_reading(client, fake_gemini):
    response = _upload(client, _image_bytes((100, 75), fmt="JPEG"), name="m.jpg", mime="image/jpeg", hint="old mouse")
    assert response.status_code == 200
    body = response.json()
    assert body["source"] == "gemini" and body["model"] == "primary-model" and body["warnings"] == []
    assert body["item"]["category"] == "wired_mouse"
    wheel, cable = body["visible_components"]
    assert (wheel["id"], cable["id"]) == ("c1", "c2")
    assert wheel["box"] == {"x": 0.45, "y": 0.1, "w": 0.1, "h": 0.2}
    catalog = get_catalog()
    assert wheel["what_it_does"] == catalog.component("scroll_wheel").what_it_does
    assert wheel["test_id"] == catalog.component("scroll_wheel").test_id
    visible_types = {"scroll_wheel", "usb_cable"}
    expected_likely = [s.component_type for s in catalog.item("wired_mouse").likely_inside if s.component_type not in visible_types]
    assert [c["component_type"] for c in body["likely_inside"]] == expected_likely
    assert body["pathway"] == catalog.item("wired_mouse").pathway
    (call,) = fake_gemini.calls
    assert '"old mouse"' in call["input"][1]["text"]
    assert client.get(f"/api/scan/{body['scan_id']}").json() == body


def test_unreadable_ai_answer_is_never_a_500(client, fake_gemini):
    fake_gemini.reply.output_text = "<html>Service error</html>"
    response = _upload(client, _image_bytes())
    assert response.status_code == 200
    body = response.json()
    assert body["source"] == "unavailable" and "couldn't be read" in body["warnings"][0]
    assert _stored_size(client, body["image_url"]) == (64, 48)


# -------------------------------------------------------------- read back


def test_unknown_scan_and_image_are_404(client):
    assert client.get("/api/scan/doesnotexist").status_code == 404
    assert client.get("/api/scan/doesnotexist/image").status_code == 404
    assert client.get("/api/scan/bad.id/image").status_code == 404


# ----------------------------------------------------------------- identify


def test_identify_unknown_scan_is_404(client):
    response = client.post("/api/scan/nosuchscan01/identify", json={"category": "wired_mouse"})
    assert response.status_code == 404


def test_identify_unknown_category_is_422(client):
    scan_id = _upload(client, _image_bytes()).json()["scan_id"]
    response = client.post(f"/api/scan/{scan_id}/identify", json={"category": "toaster"})
    assert response.status_code == 422
    assert "toaster" in response.json()["detail"]


def test_identify_returns_catalog_template_and_persists(client):
    first = _upload(client, _image_bytes()).json()
    response = client.post(f"/api/scan/{first['scan_id']}/identify", json={"category": "wired_mouse"})
    assert response.status_code == 200
    body = response.json()
    mouse = get_catalog().item("wired_mouse")
    assert body["source"] == "manual" and body["scan_id"] == first["scan_id"] and body["warnings"] == []
    assert body["image_url"] == first["image_url"] and body["created_at"] == first["created_at"]
    assert body["item"]["category"] == "wired_mouse" and body["item"]["label"] == mouse.label
    assert [c["component_type"] for c in body["visible_components"]] == mouse.visible_components
    assert all(c["box"] is None for c in body["visible_components"])
    assert body["visible_components"][0]["id"] == "c1"
    assert body["pathway"] == mouse.pathway and body["follow_ups"][0]["kind"] == "test"
    assert client.get(f"/api/scan/{first['scan_id']}").json() == body


# -------------------------------------------------------------------- sample


@pytest.fixture()
def sample_dir(tmp_path, monkeypatch):
    folder = tmp_path / "sample_scan"
    folder.mkdir()
    Image.new("RGB", (800, 600), (210, 210, 205)).save(folder / "mouse.jpg", quality=90)
    annotations = {
        "image": "mouse.jpg",
        "width": 800,
        "height": 600,
        "item": {
            "category": "wired_mouse",
            "label": "Wired USB mouse",
            "specific_model": None,
            "confidence": "high",
            "evidence": "A scroll wheel, two buttons and a USB cable.",
            "usb_powered_intact": True,
        },
        "visible_components": [
            {"component_type": "scroll_wheel", "label": "Scroll wheel", "box": {"x": 0.45, "y": 0.2, "w": 0.1, "h": 0.15}, "confidence": "high"},
            {"component_type": "usb_cable", "label": "USB cable", "box": {"x": 0.47, "y": 0.0, "w": 0.06, "h": 0.12}, "confidence": "high"},
        ],
        "notes": "Test fixture.",
    }
    (folder / "annotations.json").write_text(json.dumps(annotations), encoding="utf-8")
    monkeypatch.setattr(scan_store, "SAMPLE_DIR", folder)
    return folder


def test_sample_scan_from_fixture(client, sample_dir):
    response = client.get("/api/scan/sample")
    assert response.status_code == 200
    body = response.json()
    assert body["source"] == "sample" and body["scan_id"] == "sample-mouse" and body["warnings"] == []
    assert body["image_url"] == "/api/scan/sample-mouse/image"
    assert (body["image_width"], body["image_height"]) == (800, 600)
    wheel, cable = body["visible_components"]
    assert wheel["box"] == {"x": 0.45, "y": 0.2, "w": 0.1, "h": 0.15}
    assert wheel["what_it_does"] == get_catalog().component("scroll_wheel").what_it_does
    assert cable["id"] == "c2"
    assert _stored_size(client, body["image_url"]) == (800, 600)
    assert client.get("/api/scan/sample-mouse").json() == body


def test_identify_on_sample_then_sample_resets(client, sample_dir):
    client.get("/api/scan/sample")
    manual = client.post("/api/scan/sample-mouse/identify", json={"category": "wired_mouse"}).json()
    assert manual["source"] == "manual" and manual["scan_id"] == "sample-mouse"
    assert client.get("/api/scan/sample-mouse").json()["source"] == "manual"
    assert client.get("/api/scan/sample").json()["source"] == "sample"
    assert client.get("/api/scan/sample-mouse").json()["source"] == "sample"


def test_sample_image_is_rebuilt_when_the_source_changes(client, sample_dir):
    assert _stored_size(client, "/api/scan/sample-mouse/image") == (800, 600)
    Image.new("RGB", (400, 300), (0, 0, 0)).save(sample_dir / "mouse.jpg")
    assert _stored_size(client, "/api/scan/sample-mouse/image") == (400, 300)


def test_missing_sample_files_are_503(client, tmp_path, monkeypatch):
    monkeypatch.setattr(scan_store, "SAMPLE_DIR", tmp_path / "nothing_here")
    response = client.get("/api/scan/sample")
    assert response.status_code == 503
    assert response.json() == {"detail": "Sample scan files are missing."}
    assert client.get("/api/scan/sample-mouse/image").status_code == 503


def test_malformed_sample_annotations_are_503(client, sample_dir):
    (sample_dir / "annotations.json").write_text('{"image": "mouse.jpg"}', encoding="utf-8")
    response = client.get("/api/scan/sample")
    assert response.status_code == 503
    assert response.json() == {"detail": "Sample scan files could not be read."}
