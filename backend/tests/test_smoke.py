from app.catalog import get_catalog


def test_health_reports_no_key_in_tests(client):
    body = client.get("/api/health").json()
    assert body["ok"] is True
    assert body["gemini_configured"] is False


def test_catalog_has_wired_mouse_with_known_components():
    cat = get_catalog()
    mouse = cat.item("wired_mouse")
    assert mouse is not None and mouse.pathway == "build"
    for cid in mouse.visible_components + [s.component_type for s in mouse.likely_inside]:
        assert cat.component(cid) is not None, cid
