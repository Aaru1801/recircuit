"""Scan API: upload a photo, read a scan back, use the sample scan, or name the item by hand.

Mounted at /api/scan (see app/main.py). Routes are plain ``def`` so the blocking Gemini
call runs in FastAPI's thread pool.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse

from ..catalog import get_catalog
from ..models import IdentifyRequest, ScanResult
from ..services import scan_store, vision

router = APIRouter()

NOT_FOUND = "No scan with that id. Scan the item again or use the sample scan."


@router.post("", response_model=ScanResult)
def create_scan(
    image: Annotated[UploadFile, File(description="Photo of the item (JPG or PNG, up to 15 MB)")],
    hint: Annotated[str | None, Form(description="Optional: what the user says the item is")] = None,
) -> ScanResult:
    if image.size is not None and image.size > scan_store.MAX_UPLOAD_BYTES:
        raise HTTPException(413, scan_store.TOO_LARGE)
    raw = image.file.read(scan_store.MAX_UPLOAD_BYTES + 1)
    try:
        processed = scan_store.process_image(raw)
    except scan_store.ImageRejected as exc:
        raise HTTPException(exc.status_code, exc.detail) from exc

    scan_id = scan_store.new_scan_id()
    scan_store.save_image(scan_id, processed.jpeg)
    meta = vision.ScanMeta(
        scan_id=scan_id,
        image_url=scan_store.image_url(scan_id),
        image_width=processed.width,
        image_height=processed.height,
        created_at=_now(),
    )
    result = vision.scan_photo(processed.jpeg, hint, meta)
    scan_store.save_result(result)
    return result


@router.get("/sample", response_model=ScanResult)
def sample_scan() -> ScanResult:
    """A fresh copy of the bundled sample scan (also resets any manual pick made on it)."""
    result = _build_sample()
    scan_store.save_result(result)
    return result


@router.get("/{scan_id}", response_model=ScanResult)
def get_scan(scan_id: str) -> ScanResult:
    return _load_scan(scan_id)


@router.get("/{scan_id}/image", response_class=FileResponse)
def scan_image(scan_id: str) -> FileResponse:
    if scan_id == scan_store.SAMPLE_SCAN_ID:
        try:
            path = scan_store.sample_image().path
        except scan_store.SampleUnavailable as exc:
            raise HTTPException(503, exc.detail) from exc
    else:
        found = scan_store.image_path(scan_id)
        if found is None:
            raise HTTPException(404, NOT_FOUND)
        path = found
    return FileResponse(path, media_type="image/jpeg")


@router.post("/{scan_id}/identify", response_model=ScanResult)
def identify(scan_id: str, body: IdentifyRequest) -> ScanResult:
    base = _load_scan(scan_id)
    if get_catalog().item(body.category) is None:
        raise HTTPException(422, f'"{body.category}" is not an item type ReCircuit knows.')
    result = vision.result_from_manual(body.category, base)
    scan_store.save_result(result)
    return result


def _load_scan(scan_id: str) -> ScanResult:
    result = scan_store.load_result(scan_id)
    if result is None and scan_id == scan_store.SAMPLE_SCAN_ID:
        result = _build_sample()
        scan_store.save_result(result)
    if result is None:
        raise HTTPException(404, NOT_FOUND)
    return result


def _build_sample() -> ScanResult:
    try:
        annotations, image = scan_store.load_sample()
    except scan_store.SampleUnavailable as exc:
        raise HTTPException(503, exc.detail) from exc
    meta = vision.ScanMeta(
        scan_id=scan_store.SAMPLE_SCAN_ID,
        image_url=scan_store.image_url(scan_store.SAMPLE_SCAN_ID),
        image_width=image.width,
        image_height=image.height,
        created_at=_now(),
    )
    return vision.result_from_sample(annotations, meta)


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")
