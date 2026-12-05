"""Scan storage: photo intake, saved results and the bundled sample scan.

Every scan lives in ``<runtime_dir>/scans`` as ``<scan_id>.jpg`` (the processed photo
that all boxes refer to) plus ``<scan_id>.json`` (the ScanResult).
"""

from __future__ import annotations

import io
import logging
import math
import os
import re
from dataclasses import dataclass
from pathlib import Path
from uuid import uuid4

from PIL import Image, ImageOps
from pydantic import BaseModel, ValidationError

from ..config import DATA_DIR, get_settings
from ..models import Confidence, ScanResult

log = logging.getLogger(__name__)

MAX_UPLOAD_BYTES = 15 * 1024 * 1024
MAX_SIDE = 1600
JPEG_QUALITY = 85

SAMPLE_SCAN_ID = "sample-mouse"
# Module attribute (not a constant baked into functions) so tests can point it elsewhere.
SAMPLE_DIR = DATA_DIR / "sample_scan"

TOO_LARGE = "That photo is too large. Use one under 15 MB."
UNREADABLE = "Couldn't read that image. Use a JPG or PNG photo."
SAMPLE_MISSING = "Sample scan files are missing."
SAMPLE_UNREADABLE = "Sample scan files could not be read."

_ID_RE = re.compile(r"[A-Za-z0-9_-]{1,64}")


class ImageRejected(Exception):
    """The upload can't be used; ``status_code`` and ``detail`` go straight to the HTTP error."""

    def __init__(self, status_code: int, detail: str) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


class SampleUnavailable(Exception):
    """The bundled sample scan files are missing or malformed."""

    def __init__(self, detail: str) -> None:
        super().__init__(detail)
        self.detail = detail


@dataclass(frozen=True)
class ProcessedImage:
    jpeg: bytes
    width: int
    height: int


@dataclass(frozen=True)
class StoredImage:
    path: Path
    width: int
    height: int


# ------------------------------------------------------------------ sample format


class SampleBox(BaseModel):
    x: float
    y: float
    w: float
    h: float


class SampleItem(BaseModel):
    category: str
    label: str
    specific_model: str | None = None
    confidence: Confidence = "high"
    evidence: str
    usb_powered_intact: bool = True


class SampleComponent(BaseModel):
    component_type: str
    label: str
    box: SampleBox | None = None
    confidence: Confidence = "high"


class SampleAnnotations(BaseModel):
    """``data/sample_scan/annotations.json``: a hand-annotated photo of a wired mouse."""

    image: str = "mouse.jpg"
    width: int | None = None
    height: int | None = None
    item: SampleItem
    visible_components: list[SampleComponent] = []
    notes: str = ""


# ------------------------------------------------------------------------- paths


def scans_dir() -> Path:
    path = get_settings().runtime_dir / "scans"
    path.mkdir(parents=True, exist_ok=True)
    return path


def new_scan_id() -> str:
    return uuid4().hex[:12]


def is_valid_id(scan_id: str) -> bool:
    return bool(_ID_RE.fullmatch(scan_id))


def image_url(scan_id: str) -> str:
    return f"/api/scan/{scan_id}/image"


def _write_atomic(path: Path, data: bytes) -> None:
    tmp = path.with_name(f".{path.name}.{uuid4().hex}.tmp")
    tmp.write_bytes(data)
    os.replace(tmp, path)


# ---------------------------------------------------------------------- images


def process_image(raw: bytes) -> ProcessedImage:
    """Normalise a photo: upright (EXIF), RGB, at most MAX_SIDE px, JPEG. Drops all metadata."""
    if len(raw) > MAX_UPLOAD_BYTES:
        raise ImageRejected(413, TOO_LARGE)
    try:
        with Image.open(io.BytesIO(raw)) as opened:
            # JPEG only: decode at a reduced scale when the photo is far bigger than needed.
            scale = MAX_SIDE / max(opened.size)
            if scale < 1:
                opened.draft("RGB", (math.ceil(opened.width * scale), math.ceil(opened.height * scale)))
            image = _flatten(ImageOps.exif_transpose(opened))
            image.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)
            buffer = io.BytesIO()
            image.save(buffer, format="JPEG", quality=JPEG_QUALITY, optimize=True)
    except Image.DecompressionBombError as exc:
        raise ImageRejected(413, "That photo is too large to process. Try a smaller photo.") from exc
    except Exception as exc:  # Pillow raises many error types for broken or unsupported files
        raise ImageRejected(415, UNREADABLE) from exc
    return ProcessedImage(jpeg=buffer.getvalue(), width=image.width, height=image.height)


def _flatten(image: Image.Image) -> Image.Image:
    """RGB on a white background, so transparent PNGs don't turn black."""
    if image.mode in ("RGBA", "LA", "PA") or (image.mode == "P" and "transparency" in image.info):
        rgba = image.convert("RGBA")
        background = Image.new("RGB", rgba.size, (255, 255, 255))
        background.paste(rgba, mask=rgba.getchannel("A"))
        return background
    return image.convert("RGB")


def save_image(scan_id: str, jpeg: bytes) -> None:
    _write_atomic(scans_dir() / f"{scan_id}.jpg", jpeg)


def image_path(scan_id: str) -> Path | None:
    if not is_valid_id(scan_id):
        return None
    path = scans_dir() / f"{scan_id}.jpg"
    return path if path.is_file() else None


# --------------------------------------------------------------------- results


def save_result(result: ScanResult) -> None:
    _write_atomic(scans_dir() / f"{result.scan_id}.json", result.model_dump_json(indent=2).encode())


def load_result(scan_id: str) -> ScanResult | None:
    if not is_valid_id(scan_id):
        return None
    path = scans_dir() / f"{scan_id}.json"
    if not path.is_file():
        return None
    try:
        return ScanResult.model_validate_json(path.read_bytes())
    except ValidationError:
        log.warning("Ignoring unreadable scan file %s", path, exc_info=True)
        return None


# ---------------------------------------------------------------------- sample


def load_sample() -> tuple[SampleAnnotations, StoredImage]:
    """Read the sample annotations and make sure its processed photo is in the scan store."""
    annotations_path = SAMPLE_DIR / "annotations.json"
    if not annotations_path.is_file():
        raise SampleUnavailable(SAMPLE_MISSING)
    try:
        annotations = SampleAnnotations.model_validate_json(annotations_path.read_bytes())
    except ValidationError as exc:
        log.warning("Sample annotations are malformed: %s", exc)
        raise SampleUnavailable(SAMPLE_UNREADABLE) from exc
    return annotations, sample_image(annotations.image)


def sample_image(filename: str = "mouse.jpg") -> StoredImage:
    """The sample photo, processed like an upload; rebuilt whenever the source file changes."""
    if Path(filename).name != filename:
        raise SampleUnavailable(SAMPLE_UNREADABLE)
    source = SAMPLE_DIR / filename
    if not source.is_file():
        raise SampleUnavailable(SAMPLE_MISSING)
    stat = source.stat()
    key = f"{source.resolve()}|{stat.st_mtime_ns}|{stat.st_size}"
    cached = scans_dir() / f"{SAMPLE_SCAN_ID}.jpg"
    key_file = scans_dir() / f"{SAMPLE_SCAN_ID}.source"
    if cached.is_file() and key_file.is_file() and key_file.read_text(encoding="utf-8") == key:
        try:
            with Image.open(cached) as image:
                return StoredImage(path=cached, width=image.width, height=image.height)
        except OSError:
            log.warning("Rebuilding unreadable cached sample image %s", cached)
    try:
        processed = process_image(source.read_bytes())
    except ImageRejected as exc:
        raise SampleUnavailable(SAMPLE_UNREADABLE) from exc
    _write_atomic(cached, processed.jpeg)
    _write_atomic(key_file, key.encode("utf-8"))
    return StoredImage(path=cached, width=processed.width, height=processed.height)
