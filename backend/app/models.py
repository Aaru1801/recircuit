"""API schemas shared by every router.

This file is the contract between the backend and the frontend; every model here
is mirrored by hand in ``frontend/src/api/types.ts``. Change both together.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

Confidence = Literal["high", "medium", "low"]


# --------------------------------------------------------------------------- scan


class Box(BaseModel):
    """Axis-aligned box in image space, normalised 0..1 with the origin top-left."""

    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)
    w: float = Field(ge=0, le=1)
    h: float = Field(ge=0, le=1)


class ItemIdentification(BaseModel):
    category: str  # catalog item id (e.g. "wired_mouse") or "unknown"
    label: str  # plain-language name, e.g. "Wired optical mouse"
    specific_model: str | None = None  # only when a label/marking makes it readable
    confidence: Confidence
    evidence: str  # what in the photo supports the identification
    usb_powered_intact: bool  # in scope for the first build pathway


class VisibleComponent(BaseModel):
    id: str
    component_type: str  # catalog component id, or "other"
    label: str
    box: Box | None = None  # None when the position in the photo is unknown
    confidence: Confidence
    what_it_does: str
    why_useful: str
    how_to_check: str
    test_id: str | None = None  # in-app functional test, e.g. "scroll_test"


class LikelyComponent(BaseModel):
    component_type: str
    label: str
    why_likely: str
    how_to_confirm: str
    confidence: Confidence


class FollowUp(BaseModel):
    kind: Literal["photo", "test"]
    prompt: str  # what to do, e.g. "Take a close-up of the label on the underside"
    reason: str  # what uncertainty it resolves
    test_id: str | None = None


class Hazard(BaseModel):
    kind: str  # e.g. "lithium_battery", "mains_voltage", "crt"
    note: str


class ScanResult(BaseModel):
    scan_id: str
    source: Literal["gemini", "sample", "manual", "unavailable"]
    model: str | None = None  # Gemini model id when source == "gemini"
    image_url: str  # e.g. /api/scan/<scan_id>/image
    image_width: int
    image_height: int
    created_at: str  # ISO 8601
    item: ItemIdentification
    visible_components: list[VisibleComponent]
    likely_inside: list[LikelyComponent]
    follow_ups: list[FollowUp]
    hazards: list[Hazard]
    pathway: Literal["build", "collect"]
    pathway_note: str
    warnings: list[str] = []


class IdentifyRequest(BaseModel):
    category: str  # catalog item id chosen by the user


# ---------------------------------------------------------------------- inventory

InventoryStatus = Literal["untested", "working", "faulty", "partial"]


class TestRecord(BaseModel):
    test_id: str  # "scroll_test", "button_test", "usb_enumeration", ...
    label: str
    passed: bool
    detail: str  # e.g. "5/5 targets, 23 wheel events, notched pattern"
    at: str  # ISO 8601


class InventoryItemIn(BaseModel):
    kind: Literal["component", "assembly", "device"]
    component_type: str  # catalog component or assembly id
    label: str
    source_scan_id: str | None = None
    source_item_label: str | None = None
    status: InventoryStatus = "untested"
    tests: list[TestRecord] = []
    notes: str | None = None


class InventoryItem(InventoryItemIn):
    id: str
    created_at: str
    updated_at: str


class InventoryPatch(BaseModel):
    label: str | None = None
    status: InventoryStatus | None = None
    tests: list[TestRecord] | None = None  # replaces the list when given
    notes: str | None = None


# ----------------------------------------------------------------- recommendations


class Constraints(BaseModel):
    no_soldering: bool = False
    no_3d_printer: bool = False
    only_owned_parts: bool = False


class RecommendationRequest(BaseModel):
    constraints: Constraints = Constraints()
    city: str = "oakville"


class PartUse(BaseModel):
    component_type: str
    label: str
    inventory_item_id: str | None = None
    status: Literal["working", "untested", "faulty", "missing"]
    note: str  # e.g. "Passed the scroll test (5/5)" or "Run the click test first"


class NeededPart(BaseModel):
    name: str
    how: Literal["buy", "borrow", "fabricate", "household"]
    cost_cad_low: float
    cost_cad_high: float
    note: str
    optional: bool = False


class LocalUse(BaseModel):
    venue_id: str
    venue_name: str
    use: str  # always phrased as a potential use


class ScoreBreakdown(BaseModel):
    reuse: float  # 0..1 share of required parts already in inventory (tested parts weigh more)
    missing_parts: int  # required items still to buy/borrow/fabricate
    local_fit: float  # 0..1 how well the build matches local potential uses


class CostRange(BaseModel):
    low: float
    high: float


class ProjectRecommendation(BaseModel):
    project_id: str
    title: str
    tagline: str
    what_it_does: str
    who_uses_it: str
    score: float
    score_breakdown: ScoreBreakdown
    uses_parts: list[PartUse]
    still_needed: list[NeededPart]
    fabrication: Literal["3d_print", "cardboard", "none"]
    fabricated_part_id: str | None = None  # "cradle" opens the parametric generator
    tools: list[str]
    build_time_minutes: int
    difficulty: Literal["easy", "moderate", "hard"]
    requires_soldering: bool
    proof_test: str
    preserves_assembly: str | None = None
    local_uses: list[LocalUse]
    total_cost_cad: CostRange
    upgrade_path: str | None = None
    has_guide: bool  # True when the 3D workbench has a step-by-step guide for it


class ExcludedProject(BaseModel):
    project_id: str
    title: str
    reason: str


class RecommendationResponse(BaseModel):
    projects: list[ProjectRecommendation]  # at most 3, best first
    excluded: list[ExcludedProject]
    inventory_count: int


# --------------------------------------------------------------------- geometry


class CradleParams(BaseModel):
    """Parametric snap-on cradle (a one-piece hood) for a wired mouse. All mm.

    Frame: right-handed, Z up (z = 0 is the table). Y runs along the mouse from its
    front edge (cable end, y = 0) to its rear (y = mouse_length). X is across the
    width, centred; +X is to your right when you look at the FRONT of the mouse.
    """

    # Measured on the user's mouse
    mouse_length: float = Field(113.0, ge=60, le=160)
    mouse_width: float = Field(62.0, ge=35, le=100)
    mouse_height: float = Field(38.0, ge=18, le=60)  # tallest point (palm hump)
    front_height: float = Field(34.0, ge=12, le=60)  # shell height just behind the wheel
    wheel_offset: float = Field(28.0, ge=10, le=80)  # front edge -> wheel centre
    wheel_slot_length: float = Field(22.0, ge=8, le=45)  # exposed wheel, front-to-back
    wheel_slot_width: float = Field(9.0, ge=4, le=20)  # exposed wheel, side-to-side
    cable_diameter: float = Field(3.5, ge=1.5, le=8)
    cable_exit_height: float = Field(10.0, ge=2, le=30)  # cable centre where it leaves the mouse
    # Design choices
    cradle_width: float = Field(63.0, ge=36, le=110)  # inner width of the hood
    wheel_clearance: float = Field(2.0, ge=0.5, le=8)  # gap around the wheel opening
    cable_exit_offset: float = Field(0.0, ge=-40, le=40)  # notch centre, +X = right seen from front
    cable_exit_width: float = Field(5.0, ge=2, le=14)
    # Advanced
    wall: float = Field(2.4, ge=1.2, le=5)
    deck: float = Field(2.0, ge=1.2, le=5)
    top_gap: float = Field(0.8, ge=0, le=5)  # air between mouse shell and deck underside
    end_clearance: float = Field(0.6, ge=0, le=4)  # front/back play
    snap_depth: float = Field(0.8, ge=0, le=2.5)  # inward ridge depth
    snap_height: float = Field(6.0, ge=2, le=25)  # ridge centre height above the table
    mount_tabs: bool = True


PartVariant = Literal["full", "fit_sample"]


class PartRequest(BaseModel):
    params: CradleParams = CradleParams()
    variant: PartVariant = "full"


class CradleDerived(BaseModel):
    outer_width: float
    outer_length: float
    outer_height: float
    inner_width: float
    inner_length: float
    front_inner_height: float  # deck underside height over the wheel section
    rear_inner_height: float  # deck underside height over the palm section
    step_y: float  # y where the low front deck steps up to the rear deck
    window_length: float
    window_width: float
    window_center_y: float
    cable_notch_width: float
    cable_notch_height: float
    fit_sample_y0: float
    fit_sample_y1: float
    est_print_minutes: int
    filament_grams: float
    filament_cost_cad: float


class MeshResponse(BaseModel):
    variant: PartVariant
    positions: list[float]  # flat xyz triples, mm, frame as in CradleParams
    indices: list[int]  # flat triangle vertex indices, counter-clockwise outward
    triangle_count: int
    bbox_min: list[float]
    bbox_max: list[float]
    volume_mm3: float
    watertight: bool
    derived: CradleDerived
    warnings: list[str]
    params: CradleParams


class FieldGuide(BaseModel):
    key: str  # CradleParams field name
    label: str
    group: Literal["measured", "design", "advanced"]
    unit: str
    min: float
    max: float
    step: float
    help: str  # one sentence: what it controls in the fit
    how_to_measure: str | None = None  # for measured fields: exactly where to put the ruler
    view: Literal["top", "side", "front"] | None = None  # which diagram shows it


class CradleDefaults(BaseModel):
    params: CradleParams
    donor_label: str  # e.g. "Typical wired USB mouse (Logitech M100-class)"
    donor_note: str  # why the defaults are approximate
    fields: list[FieldGuide]


# ------------------------------------------------------------------------- city

Layer = Literal["use", "build", "leftovers"]


class Verification(BaseModel):
    status: Literal["verified", "unverified"]
    source_url: str | None = None
    source_title: str | None = None
    checked: str | None = None  # ISO date the source was read
    note: str | None = None


class PotentialUse(BaseModel):
    project_id: str
    title: str
    what_visitors_do: str
    who_it_helps: str
    what_needs_to_happen: list[str]


class Venue(BaseModel):
    id: str
    name: str
    address: str
    lng: float
    lat: float
    layer: Layer
    category: str  # library, museum, community_centre, makerspace, repair_cafe, ewaste_depot, ...
    summary: str
    potential_uses: list[PotentialUse] = []
    services: list[str] = []
    accepts: list[str] = []
    not_accepted: list[str] = []
    accepting_donations: bool | None = None  # True only when a cited source confirms it
    requesting_device: bool | None = None  # True only when a cited source confirms it
    verification: Verification
    website: str | None = None


class CommunityNeed(BaseModel):
    id: str
    title: str
    description: str
    requester: str  # sample needs say plainly that they are samples
    is_sample: bool
    project_ids: list[str]
    venue_categories: list[str] = []  # where such a need would typically be placed


class CityData(BaseModel):
    id: str
    name: str
    region: str
    center: list[float]  # [lng, lat]
    zoom: float
    venues: list[Venue]
    needs: list[CommunityNeed]
    data_checked: str
    disclaimer: str


class CollectItem(BaseModel):
    item_category: str
    label: str
    why: str
    provides: list[str]  # plain-language part names it contributes
    priority: Literal["best", "good", "backup"]


class ReverseProject(BaseModel):
    project_id: str
    title: str
    tagline: str
    requires_soldering: bool
    difficulty: Literal["easy", "moderate", "hard"]


class ReverseResult(BaseModel):
    need: CommunityNeed
    projects: list[ReverseProject]
    collect: list[CollectItem]
    build_venue_ids: list[str]
    leftovers_venue_ids: list[str]
    use_venue_ids: list[str]


class NeedMatchRequest(BaseModel):
    text: str = Field(min_length=3, max_length=300)


class NeedMatch(BaseModel):
    need: CommunityNeed
    score: float


# ---------------------------------------------------------------------- health


class Health(BaseModel):
    ok: bool
    gemini_configured: bool
    gemini_model: str
    version: str
