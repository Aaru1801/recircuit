"""Project database schema and the "what can I make with what I already have?" ranking.

projects.json is validated against the models below each time it is used. The file is
small, so there is no cache to go stale when the data changes.

Score = 0.55 * reuse + 0.25 * (1 - min(missing, 5) / 5) + 0.20 * local_fit, where
- reuse is the mean credit over a project's required parts (working 1, untested or
  partial 0.5, faulty or missing 0), matched by component_type or `satisfied_by`;
- missing counts unmet required parts plus the non-optional buy/borrow/fabricate needs
  of the active build mode (3D print, cardboard or none);
- local_fit is min(1, matching "use" venues / 3).
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Literal

from pydantic import BaseModel, Field, TypeAdapter, model_validator

from ..catalog import Catalog
from ..models import (
    Constraints,
    CostRange,
    ExcludedProject,
    InventoryItem,
    LocalUse,
    NeededPart,
    PartUse,
    ProjectRecommendation,
    RecommendationResponse,
    ScoreBreakdown,
    Venue,
)

Mode = Literal["none", "print", "cardboard"]

VENUE_CATEGORIES = frozenset(
    {
        "library",
        "museum",
        "community_centre",
        "school",
        "makerspace",
        "repair_cafe",
        "college",
        "ewaste_depot",
        "retail_takeback",
        "battery_dropoff",
        "hhw_depot",
    }
)

TEST_NAMES = {"scroll_test": "scroll test", "button_test": "click test", "usb_enumeration": "USB check"}

MAX_RESULTS = 3


# ------------------------------------------------------------------ schema


class NeedSpec(BaseModel):
    name: str
    how: Literal["buy", "borrow", "fabricate", "household"]
    cost_cad_low: float = Field(ge=0)
    cost_cad_high: float = Field(ge=0)
    note: str
    optional: bool = False
    mode: Literal["any", "print", "cardboard"] = "any"  # build mode the need belongs to

    @model_validator(mode="after")
    def _costs_in_order(self) -> NeedSpec:
        if self.cost_cad_high < self.cost_cad_low:
            raise ValueError(f"{self.name}: cost_cad_high is below cost_cad_low")
        return self

    def to_part(self) -> NeededPart:
        return NeededPart(
            name=self.name,
            how=self.how,
            cost_cad_low=self.cost_cad_low,
            cost_cad_high=self.cost_cad_high,
            note=self.note,
            optional=self.optional,
        )


class Requirement(BaseModel):
    component_type: str  # component or assembly id
    label: str  # noun phrase without an article, e.g. "Scroll wheel (the dial)"
    test_id: str | None = None  # the in-app test that proves this part works
    satisfied_by: list[str] = []  # other ids that also provide this part
    if_missing: NeedSpec | None = None  # what to get when nothing in the inventory fits

    def accepts(self, part_id: str) -> bool:
        return part_id == self.component_type or part_id in self.satisfied_by


class Fabrication(BaseModel):
    part_id: str | None = None  # "cradle" opens the parametric generator
    label: str | None = None  # plain name of the made part, used in exclusion reasons
    print: bool = False
    cardboard: bool = False


class Project(BaseModel):
    id: str
    title: str
    tagline: str
    what_it_does: str
    who_uses_it: str
    requires: list[Requirement] = Field(min_length=1)  # the first one is the main part
    needs: list[NeedSpec] = []
    fabrication: Fabrication = Fabrication()
    tools: list[str] = []
    tools_print: list[str] = []
    tools_cardboard: list[str] = []
    build_time_minutes: dict[Mode, int]
    difficulty: Literal["easy", "moderate", "hard"]
    requires_soldering: bool
    requires_programming: bool
    proof_test: str
    preserves_assembly: str | None = None
    use_venue_categories: list[str] = []
    use_summary: str  # a full sentence, phrased as a potential use
    upgrade_path: str | None = None
    has_guide: bool = False

    @property
    def modes(self) -> list[Mode]:
        f = self.fabrication
        modes: list[Mode] = []
        if f.print:
            modes.append("print")
        if f.cardboard:
            modes.append("cardboard")
        return modes or ["none"]

    @model_validator(mode="after")
    def _consistent(self) -> Project:
        missing_times = [m for m in self.modes if m not in self.build_time_minutes]
        if missing_times:
            raise ValueError(f"{self.id}: build_time_minutes needs {missing_times}")
        unknown = set(self.use_venue_categories) - VENUE_CATEGORIES
        if unknown:
            raise ValueError(f"{self.id}: unknown venue categories {sorted(unknown)}")
        return self


_PROJECTS = TypeAdapter(list[Project])


def load_projects(catalog: Catalog) -> list[Project]:
    projects = _PROJECTS.validate_python(catalog.projects)
    ids = [p.id for p in projects]
    if len(ids) != len(set(ids)):
        raise ValueError("projects.json repeats a project id")
    return projects


# ---------------------------------------------------------------- matching

_RANK = {"faulty": 0, "untested": 1, "partial": 2, "working": 3}
_CREDIT = {"working": 1.0, "partial": 0.5, "untested": 0.5, "faulty": 0.0, "missing": 0.0}
_PART_STATUS: dict[str, Literal["working", "untested", "faulty", "missing"]] = {
    "working": "working",
    "partial": "untested",  # half credit, and the advice is the same: test it again
    "untested": "untested",
    "faulty": "faulty",
    "missing": "missing",
}
_FRACTION = re.compile(r"(\d+)\s*/\s*(\d+)")


@dataclass(frozen=True)
class _Match:
    item: InventoryItem | None
    status: str  # an inventory status, or "missing"

    @property
    def usable(self) -> bool:
        return self.status not in ("missing", "faulty")


def _match(req: Requirement, inventory: list[InventoryItem]) -> _Match:
    """The best inventory item for a required part: working first, then direct matches."""
    best: tuple[tuple[int, bool, str], _Match] | None = None
    for item in inventory:
        if not req.accepts(item.component_type):
            continue
        direct = item.component_type == req.component_type
        status: str = item.status
        # A mouse that passed the scroll test says nothing yet about its buttons: when an
        # assembly stands in for a part, that part counts as tested only by its own test.
        if not direct and req.test_id and status == "working" and all(t.test_id != req.test_id for t in item.tests):
            status = "untested"
        key = (_RANK[status], direct, item.updated_at)
        if best is None or key > best[0]:
            best = (key, _Match(item, status))
    return best[1] if best else _Match(None, "missing")


def _test_name(test_id: str) -> str:
    return TEST_NAMES.get(test_id, test_id.replace("_", " "))


def _result(test_id: str, detail: str) -> str:
    """'scroll test (5/5)' from a test id and its detail text."""
    found = _FRACTION.search(detail)
    return _test_name(test_id) + (f" ({found.group(1)}/{found.group(2)})" if found else "")


def _note(req: Requirement, match: _Match) -> str:
    item = match.item
    if item is None:
        return "Not in your inventory yet"
    record = next((t for t in reversed(item.tests) if t.test_id == req.test_id), None) if req.test_id else None
    if match.status == "working":
        if record is None or not record.passed:
            record = next((t for t in reversed(item.tests) if t.passed), None)
        return f"Passed the {_result(record.test_id, record.detail)}" if record else "Marked as working"
    if match.status == "partial":
        if record is not None:
            return f"Partly passed the {_result(record.test_id, record.detail)}. Test it again before you build."
        return "Only partly working. Test it again before you build."
    if match.status == "untested":
        if req.test_id:
            return f"Run the {_test_name(req.test_id)} first"
        return "Not tested yet. Check that it works before you build."
    if record is not None and not record.passed:
        return f"Failed the {_result(record.test_id, record.detail)}"
    return "Marked as not working"


# ----------------------------------------------------------------- ranking


def _mode_for(project: Project, constraints: Constraints) -> Mode | None:
    """The build mode to use, or None when the constraints rule the project out."""
    f = project.fabrication
    if not (f.print or f.cardboard):
        return "none"
    if f.print and not constraints.no_3d_printer:
        return "print"
    if f.cardboard:
        return "cardboard"
    return None


def _local_uses(project: Project, venues: list[Venue]) -> tuple[list[LocalUse], float]:
    """Potential uses at "use" venues: venues that name this project first, then category matches."""
    named: list[LocalUse] = []
    by_category: list[Venue] = []
    for venue in venues:
        if venue.layer != "use":
            continue
        suggested = next((u for u in venue.potential_uses if u.project_id == project.id), None)
        if suggested is not None:
            use = suggested.what_visitors_do or suggested.title
            named.append(LocalUse(venue_id=venue.id, venue_name=venue.name, use=use))
        elif venue.category in project.use_venue_categories:
            by_category.append(venue)
    by_category.sort(key=lambda v: (project.use_venue_categories.index(v.category), v.name))
    fit = min(1.0, (len(named) + len(by_category)) / 3)
    generic = [LocalUse(venue_id=v.id, venue_name=v.name, use=project.use_summary) for v in by_category]
    return (named + generic)[:3], fit


def _evaluate(
    project: Project, inventory: list[InventoryItem], constraints: Constraints, venues: list[Venue]
) -> ProjectRecommendation | str:
    """A recommendation, or the plain-language reason the project is excluded."""
    if constraints.no_soldering and project.requires_soldering:
        return "Needs soldering, and you've chosen no soldering."
    mode = _mode_for(project, constraints)
    if mode is None:
        part = project.fabrication.label or "printed part"
        return f"Needs a 3D printer for the {part}, and you've chosen no 3D printer."

    matches = [_match(req, inventory) for req in project.requires]
    reuse = sum(_CREDIT[m.status] for m in matches) / len(matches)
    if reuse == 0:
        main = project.requires[0]
        if matches[0].status == "faulty":
            return f"Your main part didn't pass its test: {main.label}"
        return f"You don't have the main part yet: {main.label}"

    unmet = [req for req, m in zip(project.requires, matches, strict=True) if not m.usable]
    needs = [n for n in project.needs if n.mode in ("any", mode)]
    if constraints.only_owned_parts:
        lacking = [req.label for req in unmet] + [n.name for n in needs if n.how == "buy" and not n.optional]
        if lacking:
            return f"Needs parts you don't own yet: {', '.join(lacking)}"

    replacements = [req.if_missing for req in unmet if req.if_missing is not None]
    still_needed = replacements + sorted(needs, key=lambda n: n.optional)
    missing = len(unmet) + sum(
        1 for n in needs if not n.optional and n.how in ("buy", "borrow", "fabricate")
    )
    required = [n for n in still_needed if not n.optional]
    local_uses, local_fit = _local_uses(project, venues)
    score = 0.55 * reuse + 0.25 * (1 - min(missing, 5) / 5) + 0.20 * local_fit
    mode_tools = {"print": project.tools_print, "cardboard": project.tools_cardboard}.get(mode, [])

    return ProjectRecommendation(
        project_id=project.id,
        title=project.title,
        tagline=project.tagline,
        what_it_does=project.what_it_does,
        who_uses_it=project.who_uses_it,
        score=round(score, 3),
        score_breakdown=ScoreBreakdown(reuse=round(reuse, 3), missing_parts=missing, local_fit=round(local_fit, 3)),
        uses_parts=[
            PartUse(
                component_type=req.component_type,
                label=req.label,
                inventory_item_id=m.item.id if m.item else None,
                status=_PART_STATUS[m.status],
                note=_note(req, m),
            )
            for req, m in zip(project.requires, matches, strict=True)
        ],
        still_needed=[n.to_part() for n in still_needed],
        fabrication={"none": "none", "print": "3d_print", "cardboard": "cardboard"}[mode],
        fabricated_part_id=project.fabrication.part_id if mode != "none" else None,
        tools=project.tools + mode_tools,
        build_time_minutes=project.build_time_minutes[mode],
        difficulty=project.difficulty,
        requires_soldering=project.requires_soldering,
        proof_test=project.proof_test,
        preserves_assembly=project.preserves_assembly,
        local_uses=local_uses,
        total_cost_cad=CostRange(
            low=round(sum(n.cost_cad_low for n in required), 2),
            high=round(sum(n.cost_cad_high for n in required), 2),
        ),
        upgrade_path=project.upgrade_path,
        has_guide=project.has_guide,
    )


def recommend(catalog: Catalog, inventory: list[InventoryItem], constraints: Constraints) -> RecommendationResponse:
    ranked: list[ProjectRecommendation] = []
    excluded: list[ExcludedProject] = []
    for project in load_projects(catalog):
        outcome = _evaluate(project, inventory, constraints, catalog.venues)
        if isinstance(outcome, str):
            excluded.append(ExcludedProject(project_id=project.id, title=project.title, reason=outcome))
        else:
            ranked.append(outcome)
    # Stable sort: equal scores and missing counts keep the projects.json order.
    ranked.sort(key=lambda r: (-r.score, r.score_breakdown.missing_parts))
    return RecommendationResponse(projects=ranked[:MAX_RESULTS], excluded=excluded, inventory_count=len(inventory))
