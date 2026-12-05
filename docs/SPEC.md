# ReCircuit build spec (contracts every builder follows)

Brief (verbatim): `docs/BRIEF.md`. Vision AI = **Google Gemini via an AI Studio key** (user amendment).

## Layout and commands

```
recircuit/
  backend/   FastAPI (Python 3.13, uv). Run: cd backend && uv run uvicorn app.main:app --reload --port 8000
             Tests: cd backend && uv run pytest -q
  frontend/  React 19 + TS 7 + Vite 8. Run: cd frontend && npm run dev (proxies /api -> :8000)
             Check: cd frontend && npm run build && npx oxlint
```

- Contracts: `backend/app/models.py` (Pydantic) == `frontend/src/api/types.ts` (hand mirror). Typed client: `frontend/src/api/client.ts` (`api.*`). **Do not change these three files**; if a contract is wrong, say so in your report.
- TS rules: `erasableSyntaxOnly` (no `enum`, no namespaces, no parameter properties), `verbatimModuleSyntax` (use `import type` for types), `noUnusedLocals/Parameters`.
- Python: 3.13, type hints, Pydantic v2. Never call the real Gemini API in tests (conftest blanks the keys).

## Endpoints (all JSON unless noted)

| Method + path | Body -> Response | Owner |
|---|---|---|
| GET /api/health | -> Health | foundation |
| POST /api/scan | multipart `image` (+ optional `hint`) -> ScanResult | B2 |
| GET /api/scan/sample | -> ScanResult (source "sample") | B2 |
| GET /api/scan/{id} | -> ScanResult | B2 |
| GET /api/scan/{id}/image | -> image/jpeg | B2 |
| POST /api/scan/{id}/identify | IdentifyRequest -> ScanResult (source "manual") | B2 |
| GET /api/inventory | -> InventoryItem[] | B3 |
| POST /api/inventory | InventoryItemIn -> InventoryItem | B3 |
| POST /api/inventory/batch | InventoryItemIn[] -> InventoryItem[] (upsert by source_scan_id + component_type) | B3 |
| PATCH /api/inventory/{id} | InventoryPatch -> InventoryItem | B3 |
| DELETE /api/inventory/{id} | -> {ok} | B3 |
| DELETE /api/inventory | -> {ok, deleted} | B3 |
| POST /api/recommendations | RecommendationRequest -> RecommendationResponse | B3 |
| GET /api/parts/cradle/defaults | -> CradleDefaults | B1 |
| POST /api/parts/cradle/mesh | PartRequest -> MeshResponse | B1 |
| POST /api/parts/cradle/stl | PartRequest -> binary STL attachment | B1 |
| POST /api/parts/cradle/template.svg | CradleParams -> SVG attachment (1:1 mm) | B1 |
| GET /api/city/{city_id} | -> CityData | B3 |
| GET /api/city/{city_id}/needs/{need_id}/collect | -> ReverseResult | B3 |
| POST /api/city/{city_id}/match-need | NeedMatchRequest -> NeedMatch[] | B3 |
| GET /api/catalog | -> {components: ComponentInfo[], items: ItemInfo[]} | B3 |

Errors: 404 unknown id, 422 invalid input (FastAPI default `{"detail": ...}`). AI failures never 500: they return a ScanResult with `source:"unavailable"` + `warnings`.

## Shared ids (use exactly these)

- **Component ids** (`backend/data/components.json`): `scroll_wheel, scroll_encoder, mouse_button, microswitch, optical_sensor, controller_board, usb_cable, usb_plug, shell, led` (+ B3 adds others: `key_switch_matrix, keycap, camera_module, microphone, speaker_driver, amplifier_board, usb_hub_chip, power_supply, li_ion_battery, crt_tube, display_panel, aa_battery, other`).
- **Assembly ids**: `wired_mouse_assembly, usb_keyboard_assembly, usb_webcam_assembly, usb_speaker_assembly`.
- **Item ids** (`items.json`): `wired_mouse` (+ B3: `wireless_mouse, usb_keyboard, usb_webcam, usb_speakers, wired_headphones, usb_charger, laptop, smartphone, crt_monitor, game_controller`); unknown = `unknown`.
- **Test ids**: `scroll_test` (5 targets), `button_test` (left/right/middle).
- **Project ids**: `map_dial` (the end-to-end one, `has_guide: true`, `fabricated_part_id: "cradle"`), `poll_station`, `big_button_switch`, `pedal_page_turner`, `audio_guide`, `garden_cam`, `encoder_knob_v2`.
- **Venue categories**: `library, museum, community_centre, school, makerspace, repair_cafe, college, ewaste_depot, retail_takeback, battery_dropoff, hhw_depot`.
- **City id**: `oakville`.

## Inventory written after a passed scroll test (F1 posts, B3 scores)

`POST /api/inventory/batch` with, for the scanned `wired_mouse` (source_scan_id = scan_id, source_item_label = item label):
- `{kind:"assembly", component_type:"wired_mouse_assembly", label:"Wired USB mouse (intact: board, wheel, buttons, cable)", status:"working", tests:[scroll_test record]}`
- `{kind:"component", component_type:"scroll_wheel", label:"Scroll input", status:"working", tests:[scroll_test], notes:"Encoder type not identified yet (likely a mechanical rotary encoder)."}`
- `{kind:"component", component_type:"usb_cable", label:"USB cable and plug", status:"working", tests:[{test_id:"usb_enumeration", ...passed:true, detail:"Computer received wheel events over USB"}]}`
- `{kind:"component", component_type:"mouse_button", label:"Buttons (left, right, wheel)", status: "working" if button_test passed else "untested"}`
- `{kind:"component", component_type:"optical_sensor", label:"Optical sensor", status:"untested"}`
A failed scroll test posts the assembly with `status:"faulty"` (or `"partial"` if some targets hit).

## Geometry frame (B1 backend, F3 frontend)

mm, right-handed, **Z up** (z=0 table). **Y** runs from the mouse's front edge (cable end, y=0) to its rear (y=mouse_length). **X** centred; +X is to your right looking at the FRONT. The cradle is a one-piece **open-bottom hood**: walls down to the table around the mouse, a low front deck over the wheel section with the **wheel window**, a step up to the rear deck over the palm, a **cable notch** in the front wall, inward **snap ridges** on the inside of both side walls, optional **screw tabs**. It prints deck-down with no supports. `MeshResponse.derived` gives every dimension the frontend needs (e.g. `step_y`, `front_inner_height`, `rear_inner_height`, window, notch, fit-sample y-range). In three.js wrap backend-frame geometry in `<group rotation-x={-Math.PI / 2}>` (Z-up -> Y-up); units stay mm.

## Session store (frontend/src/state/store.ts, `useSession`)

`scan, scrollTest, buttonTest, inventory (+refreshInventory), constraints, selectedProjectId, cradleParams, measuredFields, cradleDerived, fitSampleChecked, housing ('printed'|'cardboard'), selectedVenueId`. Persisted to localStorage (except inventory). Feature-local state stays in the feature. **Do not edit store.ts**; report needs instead.

## Pages: agreed shape (from the brief; no reference page exists, so this is a proposal settled "as asked")

Every page: `<main className="rc-page">` (Demo: full-bleed `<main>`), `PageHeader` with eyebrow `Step N · Name`, one `h1`; sections `h2`, cards `h3`.

1. **Scan** `/` (F1): header -> capture card [Use camera (getUserMedia, rear camera, capture frame) · Upload photo (`input type=file accept=image/* capture=environment`) · Use sample scan] -> analysing state -> result: photo with **clickable markers** on visible components (box outline + numbered pin; selected = signal orange) beside a detail panel (what it does / why you'd want it / how to check + its test button) -> tabs **Visible parts | Likely inside** -> item identification (label, specific model or "model not readable", confidence, evidence) -> follow-up asks (photo/test) -> pathway: build (continue to test) or collect (hazard callout + link to /city leftovers). States: AI unavailable (warning + "What is it?" item picker -> identify, + sample), upload error, empty (no scan yet).
2. **Test** `/test` (F1): scroll test with **5 targets**, live device-pattern readout (notched wheel vs trackpad), progress 0/5 -> pass/fail result -> optional button test (left/right/wheel) -> "Save to inventory" (batch above) -> continue to Build. Keyboard-free note; reset button.
3. **Inventory drawer** (F1): dialog from the header; items grouped Assemblies / Components with StatusBadge, tests list, source item; delete; "Clear inventory".
4. **Build** `/build` (F2): header "What can I make with what I already have?" -> constraint toggles (no soldering, no 3D printer, only parts I own) -> up to 3 ranked project cards (what it does + who uses it; recovered parts with test status; still needed buy/borrow/fabricate with CAD; tools, time, difficulty; proof test; preserved assembly note; local potential uses) -> excluded projects with reasons -> "Build this" (map_dial -> /workbench). Empty: no inventory -> link to Scan.
5. **Workbench** `/workbench` (F3): two-pane: R3F canvas (bench surface) with toolbar [Recovered parts | Finished device] + Exploded toggle/slider; side panel tabs **Assemble | Make the cradle | Export**. Assemble = parts list (select <-> highlight in model) + step slider with per-step: moving piece, ghost target, arrow, fade others, "how to tell it fits". Make the cradle = measured fields (with where-to-measure diagram + Approximate/Measured badges) and design fields (cradle width, wheel clearance, cable exit) -> live regeneration + derived dims. Export = fit sample STL, full STL, cardboard template SVG, housing choice + "fit sample passed" check.
6. **City** `/city` (F4): MapLibre map of Oakville + side panel: layer toggles (Use / Build or test / Route the leftovers) with counts; venue card (summary, potential uses labelled **Potential use**, who it helps, what would need to happen, services/accepts, SourceBadge, accepting/requesting only when sourced); tab **Start from a need** (reverse): needs list (each **Sample** badge) + free text -> projects + what to collect + where to build/route; "Use this site for the demo" -> selectedVenueId -> /demo.
7. **Demo** `/demo` (F4): full-screen map; real wheel events zoom toward the selected use site (wheel press = next site; arrow keys fallback); HUD dial gauge; right rail: original scan thumbnail with markers, reused assembly + test results, fit dimensions (Measured vs Approximate), potential use + who it helps; exit link.

## UI checklist (every page task carries it)

ReCircuit pages against "journey step page" (the brief's six steps) — no family yet: 0 members of 6 placeholders; every line is a proposal settled "as asked" or by the shared layer (level 4), read 2026-12-05.

- [ ] page holder — `<main className="rc-page">` (Demo: full-bleed main) inside AppShell — the shared shell
- [ ] title — `PageHeader` (`eyebrow="Step N · Name"`, one `h1`, optional `lede`, `actions`) — the shared piece; section titles `h2`, card titles `h3`
- [ ] actions — `Button` (`primary` = the step's main action, one per view; `secondary`/`ghost` otherwise; `signal` only for live/dial actions) — the shared piece; never a clickable `div`
- [ ] status words — `Badge` / `StatusBadge` / `ProvenanceBadge` / `SourceBadge` — the shared pieces; Sample requests always `tone="sample"`, suggested uses always `tone="potential"` + the words "Potential use"
- [ ] notices — `Callout` (`info|ok|warn|danger|sample`) for AI-unavailable, hazards, sample data, errors — the shared piece; no new message boxes
- [ ] switches/tabs/numbers — `Toggle`, `Tabs`, `NumberField` — the shared pieces
- [ ] containers — `Card` (`selected` for the chosen item, `bench` on dark 3D/map surfaces) — the shared piece
- [ ] loading / empty / failure — `Spinner` + words; `EmptyState` with the next action; failures as `Callout tone="danger"` with what to do next (e.g. "Use the sample scan") — the shared pieces
- [ ] colour, spacing, radius, type — only `var(--rc-*)` tokens (spacing base 4: `--rc-space-1..8`); feature CSS in `<Feature>.module.css`; no hex literals, no off-base px; numbers/dimensions in `.rc-mono`
- [ ] elements — real `<button>`, `<a>`/`Link`, `<label>`+`<input>`, lists as `<ul>/<ol>`, dialogs with `role="dialog"` + `aria-modal` + Escape to close + focus return; markers are `<button>`s with an accessible name
- [ ] words — plain, short, sentence case, second person ("Roll the wheel…"); costs as `CA$12–18`; dimensions as `62.0 mm`
- [ ] not copied: nothing — no reference page exists; do not restyle `.rc-*` classes or edit `src/components/ui`

## File ownership (parallel builders: touch only your files)

- **B1 geometry**: `backend/app/services/geometry/**`, `backend/app/routers/parts.py`, `backend/tests/test_geometry*.py`, `backend/tests/test_parts*.py`
- **B2 vision/scan**: `backend/app/services/vision.py`, `backend/app/services/scan_store.py`, `backend/app/routers/scan.py`, `backend/tests/test_scan*.py`, `backend/tests/test_vision*.py`
- **B3 data/recommend/inventory/city**: `backend/app/catalog.py` (keep `ComponentInfo`, `ItemInfo`, `get_catalog()` API stable), `backend/app/db.py`, `backend/app/services/recommend.py`, `backend/app/services/reverse.py`, `backend/app/routers/{inventory,projects,city,catalog}.py`, `backend/data/{components,items,projects,community_needs}.json`, `backend/tests/test_{inventory,recommend,city,catalog}*.py`
- **B4 venue research**: `backend/data/oakville_venues.json` only
- **B5 sample scan**: `backend/data/sample_scan/**`
- **F1**: `frontend/src/features/{scan,test,inventory}/**`
- **F2**: `frontend/src/features/build/**`
- **F3**: `frontend/src/features/workbench/**`
- **F4**: `frontend/src/features/{city,demo}/**`
- Foundation (read-only for builders): `backend/app/{models,config,main}.py`, `frontend/src/{api,state,styles,components}/**`, `frontend/src/{App,main}.tsx`, `docs/**`.
