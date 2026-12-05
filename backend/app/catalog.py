"""Curated component / item / project / city database, loaded from backend/data/*.json.

The JSON files are the source of truth; this module only validates and indexes them.
`get_catalog()` is cached; call `get_catalog.cache_clear()` in tests after editing data.
"""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel

from .config import DATA_DIR
from .models import CommunityNeed, Confidence, FollowUp, Hazard, Venue

# Working assemblies kept whole instead of taken apart (inventory component_type values).
ASSEMBLY_LABELS: dict[str, str] = {
    "wired_mouse_assembly": "Working mouse (board, wheel and cable together)",
    "usb_keyboard_assembly": "Working keyboard (board, keys and cable together)",
    "usb_webcam_assembly": "Working webcam (camera, board and cable together)",
    "usb_speaker_assembly": "Working speakers (amplifier, speakers and cable together)",
}


class ComponentInfo(BaseModel):
    id: str
    label: str
    what_it_does: str
    why_useful: str
    how_to_check: str
    test_id: str | None = None
    hazard: str | None = None  # hazard kind when removing/handling it is unsafe
    tags: list[str] = []


class LikelyInsideSpec(BaseModel):
    component_type: str
    why_likely: str
    how_to_confirm: str
    confidence: Confidence = "medium"


class ItemInfo(BaseModel):
    id: str
    label: str
    aliases: list[str] = []
    usb_powered: bool
    assembly_id: str | None = None  # e.g. "wired_mouse_assembly"
    visible_components: list[str]  # component ids usually visible in a photo
    likely_inside: list[LikelyInsideSpec] = []
    hazards: list[Hazard] = []
    pathway: Literal["build", "collect"]
    pathway_note: str
    tests: list[str] = []  # in-app test ids that apply
    follow_ups: list[FollowUp] = []  # default follow-up asks for this item type
    provides: list[str] = []  # component/assembly ids someone could recover from it


class Catalog(BaseModel):
    components: dict[str, ComponentInfo]
    items: dict[str, ItemInfo]
    projects: list[dict[str, Any]]  # validated by app.services.recommend
    venues: list[Venue]
    needs: list[CommunityNeed]

    def component(self, component_id: str) -> ComponentInfo | None:
        return self.components.get(component_id)

    def item(self, item_id: str) -> ItemInfo | None:
        return self.items.get(item_id)

    def part_label(self, part_id: str) -> str:
        """Plain-language name for a component or assembly id."""
        if part_id in ASSEMBLY_LABELS:
            return ASSEMBLY_LABELS[part_id]
        component = self.components.get(part_id)
        return component.label if component else part_id.replace("_", " ")


def _read(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    with path.open(encoding="utf-8") as fh:
        return json.load(fh)


@lru_cache(maxsize=1)
def get_catalog(data_dir: Path = DATA_DIR) -> Catalog:
    components = [ComponentInfo(**c) for c in _read(data_dir / "components.json", [])]
    items = [ItemInfo(**i) for i in _read(data_dir / "items.json", [])]
    return Catalog(
        components={c.id: c for c in components},
        items={i.id: i for i in items},
        projects=_read(data_dir / "projects.json", []),
        venues=[Venue(**v) for v in _read(data_dir / "oakville_venues.json", [])],
        needs=[CommunityNeed(**n) for n in _read(data_dir / "community_needs.json", [])],
    )


def current_catalog() -> Catalog:
    """FastAPI dependency for the cached catalog; tests override it with fixture data."""
    return get_catalog()
