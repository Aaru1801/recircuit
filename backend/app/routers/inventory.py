"""Inventory API (mounted at /api/inventory): tested parts and working assemblies."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from .. import db
from ..models import InventoryItem, InventoryItemIn, InventoryPatch

router = APIRouter()


class DeleteResult(BaseModel):
    ok: bool


class ClearResult(BaseModel):
    ok: bool
    deleted: int


def _require_text(value: str, what: str) -> None:
    if not value.strip():
        raise HTTPException(status_code=422, detail=f"Give the part a {what}.")


def _check(item: InventoryItemIn) -> None:
    _require_text(item.component_type, "type")
    _require_text(item.label, "name")


@router.get("", response_model=list[InventoryItem])
def list_inventory() -> list[InventoryItem]:
    return db.list_items()


@router.post("", response_model=InventoryItem, status_code=201)
def add_inventory(item: InventoryItemIn) -> InventoryItem:
    _check(item)
    return db.add_item(item)


@router.post("/batch", response_model=list[InventoryItem])
def add_inventory_batch(items: list[InventoryItemIn]) -> list[InventoryItem]:
    for item in items:
        _check(item)
    return db.upsert_items(items)


@router.patch("/{item_id}", response_model=InventoryItem)
def patch_inventory(item_id: str, patch: InventoryPatch) -> InventoryItem:
    if patch.label is not None:
        _require_text(patch.label, "name")
    item = db.patch_item(item_id, patch)
    if item is None:
        raise HTTPException(status_code=404, detail="That part isn't in your inventory.")
    return item


@router.delete("/{item_id}", response_model=DeleteResult)
def delete_inventory(item_id: str) -> DeleteResult:
    if not db.delete_item(item_id):
        raise HTTPException(status_code=404, detail="That part isn't in your inventory.")
    return DeleteResult(ok=True)


@router.delete("", response_model=ClearResult)
def clear_inventory() -> ClearResult:
    return ClearResult(ok=True, deleted=db.clear_items())
