"""City data and the reverse flow: from a community need to what to collect and where.

Collect priorities, per project of the need:
- best: one item covers every required part on its own;
- good: the item covers the main (first) required part of a project nothing covers alone;
- backup: the item covers another required part of such a project.
Only build-pathway items are suggested: hazardous ones go to a collection pathway instead.
"""

from __future__ import annotations

import re
from datetime import date
from typing import Literal

from ..catalog import Catalog, ItemInfo
from ..models import CityData, CollectItem, CommunityNeed, NeedMatch, ReverseProject, ReverseResult
from .recommend import Project, Requirement, load_projects

CITY_ID = "oakville"
DEFAULT_DATA_CHECKED = "2026-12-05"
DISCLAIMER = (
    "Suggested uses are potential uses, not commitments from these organizations. "
    "Sample requests are made up for this demo. "
    "Hours and accepted items change, so check the source before you go."
)

Priority = Literal["best", "good", "backup"]
_PRIORITY_ORDER: dict[Priority, int] = {"best": 0, "good": 1, "backup": 2}


def is_known_city(city_id: str) -> bool:
    return city_id.strip().lower() == CITY_ID


def _latest_check(catalog: Catalog) -> str:
    dates: list[date] = []
    for venue in catalog.venues:
        checked = venue.verification.checked
        if not checked:
            continue
        try:
            dates.append(date.fromisoformat(checked[:10]))
        except ValueError:
            continue
    return max(dates).isoformat() if dates else DEFAULT_DATA_CHECKED


def city_data(catalog: Catalog) -> CityData:
    return CityData(
        id=CITY_ID,
        name="Oakville",
        region="Halton Region, Ontario",
        center=[-79.6877, 43.4675],
        zoom=11.6,
        venues=catalog.venues,
        needs=catalog.needs,
        data_checked=_latest_check(catalog),
        disclaimer=DISCLAIMER,
    )


def find_need(catalog: Catalog, need_id: str) -> CommunityNeed | None:
    return next((n for n in catalog.needs if n.id == need_id), None)


# ----------------------------------------------------------------- collect


def _lower_first(text: str) -> str:
    """'City map dial' -> 'city map dial', but leaves 'USB cable' alone."""
    if len(text) > 1 and text[0].isupper() and text[1].islower():
        return text[0].lower() + text[1:]
    return text


def _join(parts: list[str]) -> str:
    if len(parts) <= 1:
        return "".join(parts)
    return ", ".join(parts[:-1]) + " and " + parts[-1]


def _item_parts(item: ItemInfo) -> list[str]:
    """Ids an item gives you: its intact assembly first, then recoverable parts."""
    parts = [item.assembly_id] if item.assembly_id else []
    return parts + [p for p in item.provides if p not in parts]


def _covered(item: ItemInfo, project: Project) -> list[Requirement]:
    parts = _item_parts(item)
    return [req for req in project.requires if any(req.accepts(p) for p in parts)]


def _why(priority: Priority, item: ItemInfo, project: Project, covered: list[Requirement]) -> str:
    title = _lower_first(project.title)
    if priority == "best":
        intact = item.assembly_id is not None and any(req.accepts(item.assembly_id) for req in project.requires)
        tail = ", and you can use it as it is, without opening it." if intact else "."
        return f"Covers everything the {title} needs{tail}"
    gives = _join([_lower_first(req.label) for req in covered])
    still = _join([_lower_first(req.label) for req in project.requires if req not in covered])
    return f"Gives you the {gives} for the {title}. You'd still need the {still}."


def _collect(catalog: Catalog, projects: list[Project]) -> list[CollectItem]:
    candidates = [item for item in catalog.items.values() if item.pathway == "build"]
    solved = {p.id for p in projects if any(len(_covered(i, p)) == len(p.requires) for i in candidates)}
    relevant = {part for p in projects for req in p.requires for part in (req.component_type, *req.satisfied_by)}

    ranked: list[tuple[tuple[int, int, int, int, str], CollectItem]] = []
    for item in candidates:
        parts = _item_parts(item)
        choice: tuple[tuple[int, int, int, int, str], Priority, Project, list[Requirement]] | None = None
        for index, project in enumerate(projects):
            covered = _covered(item, project)
            if not covered:
                continue
            priority: Priority
            if len(covered) == len(project.requires):
                priority = "best"
            elif project.id in solved:
                continue  # one item already covers this build, so partial donors add nothing
            elif project.requires[0] in covered:
                priority = "good"
            else:
                priority = "backup"
            # Ties go to items that are the named part rather than a stand-in for it.
            direct = sum(1 for req in covered if req.component_type in parts)
            key = (_PRIORITY_ORDER[priority], index, -len(covered), -direct, item.label)
            if choice is None or key < choice[0]:
                choice = (key, priority, project, covered)
        if choice is None:
            continue
        key, priority, project, covered = choice
        provides = [catalog.part_label(p) for p in parts if p in relevant]
        ranked.append(
            (
                key,
                CollectItem(
                    item_category=item.id,
                    label=item.label,
                    why=_why(priority, item, project, covered),
                    provides=provides,
                    priority=priority,
                ),
            )
        )
    ranked.sort(key=lambda pair: pair[0])
    return [collect for _, collect in ranked]


def need_collect(catalog: Catalog, need: CommunityNeed) -> ReverseResult:
    by_id = {p.id: p for p in load_projects(catalog)}
    projects = [by_id[pid] for pid in need.project_ids if pid in by_id]
    project_ids = {p.id for p in projects}
    use_ids = [
        v.id
        for v in catalog.venues
        if v.layer == "use"
        and (v.category in need.venue_categories or any(u.project_id in project_ids for u in v.potential_uses))
    ]
    return ReverseResult(
        need=need,
        projects=[
            ReverseProject(
                project_id=p.id,
                title=p.title,
                tagline=p.tagline,
                requires_soldering=p.requires_soldering,
                difficulty=p.difficulty,
            )
            for p in projects
        ],
        collect=_collect(catalog, projects),
        build_venue_ids=[v.id for v in catalog.venues if v.layer == "build"],
        leftovers_venue_ids=[v.id for v in catalog.venues if v.layer == "leftovers"],
        use_venue_ids=use_ids,
    )


# --------------------------------------------------------------- matching

_STOPWORDS = frozenset(
    """a about an and any are as at be been but by can could do does for from get got has have
    help how i if in into is it its just like make me more my need needs of on or our out should
    so some something than that the their them then there these they this those to too up us use
    used using want wants was we what when where which who why will with would you your""".split()
)
# Folds everyday words onto the words the needs and project titles use.
_SYNONYMS = {
    "knob": "dial",
    "wheel": "dial",
    "screen": "display",
    "monitor": "display",
    "tv": "display",
    "vote": "feedback",
    "voting": "feedback",
    "poll": "feedback",
    "survey": "feedback",
    "opinion": "feedback",
    "camera": "cam",
    "webcam": "cam",
    "video": "cam",
    "listen": "audio",
    "listening": "audio",
    "sound": "audio",
    "hear": "audio",
    "speaker": "audio",
    "foot": "pedal",
    "feet": "pedal",
    "wildlife": "bird",
    "kid": "student",
    "child": "student",
    "children": "student",
    "pupil": "student",
    "exhibition": "exhibit",
}
_WORD = re.compile(r"[a-z0-9]+")


def _stem(word: str) -> str:
    if len(word) > 4 and word.endswith("ies"):
        return word[:-3] + "y"
    if len(word) > 5 and word.endswith("ing"):
        return word[:-3]
    if len(word) > 4 and word.endswith("ed"):
        return word[:-2]
    if len(word) > 3 and word.endswith("s") and not word.endswith("ss"):
        return word[:-1]
    return word


def _terms(text: str) -> set[str]:
    terms: set[str] = set()
    for word in _WORD.findall(text.lower()):
        if word in _STOPWORDS:
            continue
        stem = _stem(word)
        term = _SYNONYMS.get(word) or _SYNONYMS.get(stem) or stem
        if len(term) > 1:
            terms.add(term)
    return terms


def match_needs(catalog: Catalog, text: str, limit: int = 3) -> list[NeedMatch]:
    """Needs ranked by keyword overlap: a word in the need's title counts 1, a word in its
    description, its projects' titles and taglines or its venue categories counts 0.6;
    the sum is divided by the number of query words, so 1.0 means every word hit a title."""
    query = _terms(text)
    if not query:
        return []
    projects = {p.id: p for p in load_projects(catalog)}
    matches: list[NeedMatch] = []
    for need in catalog.needs:
        title_terms = _terms(need.title)
        other_terms = _terms(need.description) | _terms(" ".join(need.venue_categories).replace("_", " "))
        for pid in need.project_ids:
            if pid in projects:
                other_terms |= _terms(f"{projects[pid].title} {projects[pid].tagline}")
        total = sum(1.0 if t in title_terms else 0.6 if t in other_terms else 0.0 for t in query)
        if total > 0:
            matches.append(NeedMatch(need=need, score=round(total / len(query), 3)))
    matches.sort(key=lambda m: -m.score)  # stable: ties keep the file order
    return matches[:limit]
