import json
import shutil

import pytest

from app import db
from app.catalog import current_catalog, get_catalog
from app.config import DATA_DIR
from app.models import Constraints, InventoryItem
from app.services.recommend import load_projects, recommend

AT = "2026-12-05T15:00:00Z"
SCROLL = {"test_id": "scroll_test", "label": "Scroll test", "passed": True,
          "detail": "5/5 targets, 23 wheel events, notched pattern", "at": AT}
USB = {"test_id": "usb_enumeration", "label": "USB connection", "passed": True,
       "detail": "Computer received wheel events over USB", "at": AT}
BUTTONS = {"test_id": "button_test", "label": "Click test", "passed": True,
           "detail": "Left, right and wheel buttons registered", "at": AT}

VENUES = [
    {"id": "test_library", "name": "Test Branch Library", "address": "1 Test St", "lng": -79.69, "lat": 43.45,
     "layer": "use", "category": "library", "summary": "Fixture library.",
     "potential_uses": [{"project_id": "map_dial", "title": "Local-history map dial",
                         "what_visitors_do": "Visitors could turn the dial to zoom into local history sites.",
                         "who_it_helps": "People who find touchscreens hard to use.",
                         "what_needs_to_happen": ["Staff agree to host it."]}],
     "verification": {"status": "verified", "source_url": "https://example.org", "checked": "2026-11-30"}},
    {"id": "test_museum", "name": "Test Museum", "address": "2 Test St", "lng": -79.68, "lat": 43.44,
     "layer": "use", "category": "museum", "summary": "Fixture museum.", "verification": {"status": "unverified"}},
    {"id": "test_centre", "name": "Test Community Centre", "address": "3 Test St", "lng": -79.70, "lat": 43.46,
     "layer": "use", "category": "community_centre", "summary": "Fixture centre.",
     "verification": {"status": "unverified"}},
    {"id": "test_makerspace", "name": "Test Makerspace", "address": "4 Test St", "lng": -79.71, "lat": 43.47,
     "layer": "build", "category": "makerspace", "summary": "Fixture makerspace.",
     "verification": {"status": "unverified"}},
]


@pytest.fixture()
def catalog(tmp_path):
    """The real component/item/project/need data with fixture venues (not B4's live file)."""
    for name in ("components.json", "items.json", "projects.json", "community_needs.json"):
        shutil.copy(DATA_DIR / name, tmp_path / name)
    (tmp_path / "oakville_venues.json").write_text(json.dumps(VENUES))
    get_catalog.cache_clear()
    loaded = get_catalog(tmp_path)
    get_catalog.cache_clear()
    return loaded


@pytest.fixture()
def api(client, catalog):
    from app.main import app

    db.clear_items()
    app.dependency_overrides[current_catalog] = lambda: catalog
    yield client
    app.dependency_overrides.pop(current_catalog, None)
    db.clear_items()


def scroll_test_batch(button_passed: bool = False) -> list[dict]:
    """What the Test page saves after a passed scroll test (docs/SPEC.md)."""
    src = {"source_scan_id": "scan_demo", "source_item_label": "Wired USB mouse"}
    return [
        {**src, "kind": "assembly", "component_type": "wired_mouse_assembly",
         "label": "Wired USB mouse (intact: board, wheel, buttons, cable)", "status": "working", "tests": [SCROLL]},
        {**src, "kind": "component", "component_type": "scroll_wheel", "label": "Scroll input", "status": "working",
         "tests": [SCROLL], "notes": "Encoder type not identified yet (likely a mechanical rotary encoder)."},
        {**src, "kind": "component", "component_type": "usb_cable", "label": "USB cable and plug",
         "status": "working", "tests": [USB]},
        {**src, "kind": "component", "component_type": "mouse_button", "label": "Buttons (left, right, wheel)",
         "status": "working" if button_passed else "untested", "tests": [BUTTONS] if button_passed else []},
        {**src, "kind": "component", "component_type": "optical_sensor", "label": "Optical sensor",
         "status": "untested"},
    ]


def as_inventory(batch: list[dict]) -> list[InventoryItem]:
    return [InventoryItem(**b, id=f"inv_{n}", created_at=AT, updated_at=AT) for n, b in enumerate(batch)]


def ids(projects) -> list[str]:
    return [p.project_id for p in projects]


def test_projects_json_has_the_shared_ids(catalog):
    projects = {p.id: p for p in load_projects(catalog)}
    assert list(projects) == ["map_dial", "poll_station", "big_button_switch", "pedal_page_turner",
                              "audio_guide", "garden_cam", "encoder_knob_v2"]
    assert [p for p in projects if projects[p].has_guide] == ["map_dial"]
    assert [p for p in projects if projects[p].fabrication.part_id] == ["map_dial"]
    assert projects["map_dial"].fabrication.part_id == "cradle"
    assert {p for p in projects if projects[p].requires_soldering} == {"big_button_switch", "encoder_knob_v2"}
    main = projects["map_dial"].requires[0]
    assert (main.component_type, main.test_id) == ("wired_mouse_assembly", "scroll_test")
    chip = next(n for n in projects["encoder_knob_v2"].needs if n.how == "buy")
    assert (chip.cost_cad_low, chip.cost_cad_high) == (12, 20)


def test_passed_scroll_test_ranks_map_dial_first(api):
    api.post("/api/inventory/batch", json=scroll_test_batch())
    body = api.post("/api/recommendations", json={"constraints": {}, "city": "oakville"}).json()

    assert body["inventory_count"] == 5 and 1 <= len(body["projects"]) <= 3
    top = body["projects"][0]
    assert top["project_id"] == "map_dial"
    assert top["score_breakdown"]["reuse"] == 1.0
    assert [n for n in top["still_needed"] if n["how"] == "buy" and not n["optional"]] == []
    assert top["fabrication"] == "3d_print" and top["fabricated_part_id"] == "cradle" and top["has_guide"]
    assert top["total_cost_cad"] == {"low": 0.6, "high": 1.5}
    assert top["uses_parts"][0]["note"] == "Passed the scroll test (5/5)"
    assert all(part["status"] == "working" for part in top["uses_parts"])
    assert top["local_uses"][0] == {"venue_id": "test_library", "venue_name": "Test Branch Library",
                                    "use": "Visitors could turn the dial to zoom into local history sites."}
    assert {u["venue_id"] for u in top["local_uses"]} == {"test_library", "test_museum", "test_centre"}
    assert top["score_breakdown"]["local_fit"] == 1.0
    assert top["score"] == pytest.approx(0.55 + 0.25 * (1 - 2 / 5) + 0.20)
    scores = [p["score"] for p in body["projects"]]
    assert scores == sorted(scores, reverse=True)


def test_untested_buttons_ask_for_the_click_test(catalog):
    result = recommend(catalog, as_inventory(scroll_test_batch()), Constraints())
    poll = next(p for p in result.projects if p.project_id == "poll_station")
    buttons = next(u for u in poll.uses_parts if u.component_type == "mouse_button")
    assert buttons.status == "untested" and buttons.note == "Run the click test first"
    assert poll.score_breakdown.reuse == 0.75


def test_map_dial_stays_first_after_the_click_test(catalog):
    result = recommend(catalog, as_inventory(scroll_test_batch(button_passed=True)), Constraints())
    assert ids(result.projects)[0] == "map_dial"
    poll = next(p for p in result.projects if p.project_id == "poll_station")
    assert poll.score_breakdown.reuse == 1.0


def test_no_soldering_removes_soldered_builds(catalog):
    inventory = as_inventory(scroll_test_batch())
    baseline = recommend(catalog, inventory, Constraints())
    limited = recommend(catalog, inventory, Constraints(no_soldering=True))
    assert "big_button_switch" in ids(baseline.projects)
    reasons = {e.project_id: e.reason for e in limited.excluded}
    assert {"big_button_switch", "encoder_knob_v2"} <= set(reasons)
    assert "soldering" in reasons["big_button_switch"]
    assert not any(p.requires_soldering for p in limited.projects)
    assert ids(limited.projects) != ids(baseline.projects)


def test_no_3d_printer_switches_the_cradle_to_cardboard(catalog):
    inventory = as_inventory(scroll_test_batch())
    result = recommend(catalog, inventory, Constraints(no_3d_printer=True))
    dial = next(p for p in result.projects if p.project_id == "map_dial")
    assert dial.fabrication == "cardboard" and dial.fabricated_part_id == "cradle"
    needed = {n.name: n for n in dial.still_needed}
    assert needed["Cardboard cradle"].how == "household" and "Snap-on cradle, 3D printed" not in needed
    assert "Scissors or a craft knife" in dial.tools and "3D printer with PLA filament" not in dial.tools
    assert dial.build_time_minutes == 45 and dial.score_breakdown.missing_parts == 1
    reasons = {e.project_id: e.reason for e in result.excluded}
    assert "3D printer" in reasons["pedal_page_turner"]


def test_only_owned_parts_removes_projects_that_need_purchases(catalog):
    inventory = as_inventory(scroll_test_batch())
    result = recommend(catalog, inventory, Constraints(only_owned_parts=True))
    reasons = {e.project_id: e.reason for e in result.excluded}
    for project_id in ("big_button_switch", "encoder_knob_v2", "audio_guide"):
        assert reasons[project_id].startswith("Needs parts you don't own yet")
    assert ids(result.projects)[0] == "map_dial"
    for project in result.projects:
        assert not [n for n in project.still_needed if n.how == "buy" and not n.optional]
        assert all(u.status != "missing" for u in project.uses_parts)


def test_empty_inventory_excludes_every_project_with_a_reason(api):
    body = api.post("/api/recommendations", json={}).json()
    assert body["projects"] == [] and body["inventory_count"] == 0
    assert len(body["excluded"]) == 7
    dial = next(e for e in body["excluded"] if e["project_id"] == "map_dial")
    assert dial["reason"] == "You don't have the main part yet: Wired USB mouse (board, wheel and cable intact)"
    assert all(e["reason"].startswith("You don't have the main part yet: ") for e in body["excluded"])


def test_partial_and_failed_scroll_tests(catalog):
    partial = {**SCROLL, "passed": False, "detail": "3/5 targets, 9 wheel events"}
    mouse = {"kind": "assembly", "component_type": "wired_mouse_assembly", "label": "Wired USB mouse",
             "source_scan_id": "scan_x", "status": "partial", "tests": [partial]}
    result = recommend(catalog, as_inventory([mouse]), Constraints())
    dial = next(p for p in result.projects if p.project_id == "map_dial")
    assert dial.score_breakdown.reuse == 0.5
    assert dial.uses_parts[0].status == "untested"
    assert dial.uses_parts[0].note == "Partly passed the scroll test (3/5). Test it again before you build."

    failed = recommend(catalog, as_inventory([mouse | {"status": "faulty"}]), Constraints())
    reason = next(e.reason for e in failed.excluded if e.project_id == "map_dial")
    assert reason == "Your main part didn't pass its test: Wired USB mouse (board, wheel and cable intact)"


def test_missing_required_part_is_listed_with_its_cost(catalog):
    result = recommend(catalog, as_inventory(scroll_test_batch()), Constraints())
    audio = next(e for e in load_projects(catalog) if e.id == "audio_guide")
    rec = next((p for p in recommend(catalog, as_inventory(scroll_test_batch()), Constraints(no_soldering=True,
                no_3d_printer=True)).projects if p.project_id == "audio_guide"), None)
    assert rec is not None, [p.project_id for p in result.projects]
    speakers = rec.uses_parts[0]
    assert (speakers.status, speakers.note) == ("missing", "Not in your inventory yet")
    assert rec.still_needed[0].name == audio.requires[0].if_missing.name
    assert rec.total_cost_cad.low == 5 and rec.total_cost_cad.high == 20


def test_unknown_city_is_404(api):
    assert api.post("/api/recommendations", json={"city": "toronto"}).status_code == 404
