"""Catalog API (mounted at /api/catalog): the curated components and item types."""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from ..catalog import Catalog, ComponentInfo, current_catalog

router = APIRouter()


class ItemSummary(BaseModel):
    """ItemInfo as the frontend's ItemInfo type sees it: no likely-inside specs, hazards or follow-ups."""

    id: str
    label: str
    aliases: list[str]
    usb_powered: bool
    assembly_id: str | None
    visible_components: list[str]
    pathway: Literal["build", "collect"]
    pathway_note: str
    tests: list[str]
    provides: list[str]


class CatalogSummary(BaseModel):
    components: list[ComponentInfo]
    items: list[ItemSummary]


@router.get("", response_model=CatalogSummary)
def get_catalog_summary(catalog: Annotated[Catalog, Depends(current_catalog)]) -> CatalogSummary:
    return CatalogSummary(
        components=list(catalog.components.values()),
        items=[ItemSummary.model_validate(item.model_dump()) for item in catalog.items.values()],
    )
