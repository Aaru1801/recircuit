from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

import pytest

from app import db
from app.models import InventoryItemIn

SCROLL = {
    "test_id": "scroll_test",
    "label": "Scroll test",
    "passed": True,
    "detail": "5/5 targets, 23 wheel events, notched pattern",
    "at": "2026-12-05T15:00:00Z",
}


@pytest.fixture(autouse=True)
def empty_inventory():
    db.clear_items()
    yield
    db.clear_items()


def _is_utc_iso(value: str) -> bool:
    return datetime.fromisoformat(value).utcoffset().total_seconds() == 0


def test_add_list_patch_delete(client):
    created = client.post(
        "/api/inventory",
        json={"kind": "component", "component_type": "scroll_wheel", "label": "Scroll input", "tests": [SCROLL]},
    )
    assert created.status_code == 201
    item = created.json()
    assert item["status"] == "untested" and item["notes"] is None
    assert item["tests"][0]["detail"].startswith("5/5")
    assert _is_utc_iso(item["created_at"]) and item["created_at"] == item["updated_at"]

    assert [i["id"] for i in client.get("/api/inventory").json()] == [item["id"]]

    patched = client.patch(f"/api/inventory/{item['id']}", json={"status": "working", "notes": "Smooth wheel"}).json()
    assert patched["status"] == "working" and patched["notes"] == "Smooth wheel"
    assert patched["label"] == "Scroll input" and patched["tests"] == item["tests"]

    cleared = client.patch(f"/api/inventory/{item['id']}", json={"notes": None}).json()
    assert cleared["notes"] is None and cleared["status"] == "working"

    assert client.delete(f"/api/inventory/{item['id']}").json() == {"ok": True}
    assert client.get("/api/inventory").json() == []
    assert client.delete(f"/api/inventory/{item['id']}").status_code == 404
    assert client.patch(f"/api/inventory/{item['id']}", json={"status": "faulty"}).status_code == 404


def test_batch_upserts_by_scan_and_component_type(client):
    batch = [
        {"kind": "assembly", "component_type": "wired_mouse_assembly", "label": "Wired USB mouse",
         "source_scan_id": "scan_1", "status": "faulty"},
        {"kind": "component", "component_type": "scroll_wheel", "label": "Scroll input", "source_scan_id": "scan_1"},
    ]
    first = client.post("/api/inventory/batch", json=batch).json()
    assert [i["status"] for i in first] == ["faulty", "untested"]

    batch[0] |= {"status": "working", "tests": [SCROLL]}
    second = client.post("/api/inventory/batch", json=batch).json()
    assert [i["id"] for i in second] == [i["id"] for i in first]
    assert second[0]["status"] == "working" and second[0]["tests"][0]["test_id"] == "scroll_test"
    assert second[0]["created_at"] == first[0]["created_at"]

    other_scan = client.post("/api/inventory/batch", json=[batch[1] | {"source_scan_id": "scan_2"}]).json()
    assert other_scan[0]["id"] not in {i["id"] for i in first}
    assert len(client.get("/api/inventory").json()) == 3


def test_items_without_a_scan_always_insert(client):
    loose = {"kind": "component", "component_type": "mouse_button", "label": "Spare button"}
    client.post("/api/inventory/batch", json=[loose])
    client.post("/api/inventory/batch", json=[loose])
    assert len(client.get("/api/inventory").json()) == 2


def test_clear_reports_how_many_were_deleted(client):
    for label in ("One", "Two"):
        client.post("/api/inventory", json={"kind": "component", "component_type": "usb_cable", "label": label})
    assert client.delete("/api/inventory").json() == {"ok": True, "deleted": 2}
    assert client.get("/api/inventory").json() == []


def test_rejects_blank_and_invalid_input(client):
    blank = client.post("/api/inventory", json={"kind": "component", "component_type": "usb_cable", "label": "  "})
    assert blank.status_code == 422
    bad_status = client.post(
        "/api/inventory", json={"kind": "component", "component_type": "usb_cable", "label": "Cable", "status": "great"}
    )
    assert bad_status.status_code == 422


def test_concurrent_writes_are_all_kept():
    def add(n: int) -> None:
        db.add_item(InventoryItemIn(kind="component", component_type="usb_cable", label=f"Cable {n}"))

    with ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(add, range(40)))
    items = db.list_items()
    assert len(items) == 40 and len({i.id for i in items}) == 40
