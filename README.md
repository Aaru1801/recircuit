# ReCircuit

Turn old electronics into something your city can use. Point a camera at an old wired mouse, find the scroll
wheel, prove it still works, generate a 3D-printable (or cardboard) housing that turns it into a **dial**, and
plug it into a laptop so anyone can turn the wheel to explore a map of **Oakville**.

## The journey

1. **Scan**: camera or photo upload. Gemini identifies the item and marks the visible parts. Tap a marker to see
   what the part does, why you'd want it and how to check it. A separate *Likely inside* tab lists inferred parts.
   Items that need hazardous disassembly (lithium batteries, mains, CRTs) go to a collection pathway instead.
2. **Test**: roll the mouse wheel through five on-screen targets. 5/5 confirms the scroll input works (the encoder
   can stay unidentified). Optional click test. Results go into a reusable **inventory**.
3. **Build**: "What can I make with what I already have?" Up to three projects ranked by reuse, missing parts and
   local fit, with CAD costs, tools, time, difficulty and a proof test. Toggles: *no soldering*, *no 3D printer*,
   *only parts I own*.
4. **Workbench**: a rotatable 3D guide (exploded view, step slider, recovered parts vs finished device, parts list
   that highlights the model). Measure your mouse and the **snap-on cradle** regenerates live. Export a fit sample
   STL, the full STL, or a dimensioned cardboard template.
5. **City**: Oakville map with three layers: where the dial could be used, where to build or test it, and where to
   route the leftovers (with sources). Reverse mode starts from a community need and lists what to collect.
6. **Demo**: full-screen map that the real scroll wheel zooms into the chosen site, next to the original scan,
   the reused assembly and the fit dimensions that made the housing.

## Run it

Needs [uv](https://docs.astral.sh/uv/) and Node 22.22 or newer.

```bash
./dev.sh
```

Then open http://localhost:5173. `dev.sh` starts FastAPI on :8000 and Vite on :5173 (Vite proxies `/api`).

### Hand controls in Workbench

Open **Workbench**, select **Enable camera**, and show one or two open hands. Pinch your thumb and index finger
on each hand you want to use.

- With **one visible hand**, move your pinch sideways to orbit, or up and down to tilt.
- With **two pinched hands**, spread them to zoom in, bring them together to zoom out, or move both together to pan.
- **Release** to stop the gesture and reposition your hands.

The camera works on localhost or HTTPS and processes frames in your browser. The view presets and mouse and
touch controls are also available. With the 3D viewport focused, use the arrow keys to orbit, Shift+arrows to
pan, and +/− to zoom.

The bundled hand model is distributed under the [Apache License 2.0](frontend/public/models/LICENSE).
[MediaPipe Hand Landmarker model card](https://huggingface.co/litert-community/MediaPipe-HandLandmarker-Full)

### Gemini (AI scan)

Create `backend/.env` from the example and paste your Google AI Studio key:

```bash
cp backend/.env.example backend/.env
```

Set `GEMINI_API_KEY=...` in that file and restart. Without a key the app still works: use **Use the sample
scan**, or upload a photo and pick the item type yourself. The default model is `gemini-4-hydrogen`
(override with `GEMINI_MODEL`; fallback `GEMINI_FALLBACK_MODEL`, default `gemini-flash-latest`).

### One-server mode (for the venue laptop)

```bash
cd frontend && npm run build
```

```bash
cd backend && uv run uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Open http://localhost:8000. Phones on the same Wi-Fi can open `http://<laptop-ip>:8000` and use
**Upload a photo** (it opens the phone camera). Live camera preview in a browser needs HTTPS or localhost.

## Checks

```bash
cd backend && uv run pytest -q
```

```bash
cd frontend && npm run build && npx oxlint
```

## How it's built

- `frontend/`: React 19, TypeScript, Vite, React Three Fiber (workbench), MapLibre GL with free OpenFreeMap
  tiles (map needs internet), zustand (session saved in localStorage).
- `backend/`: FastAPI. `app/services/vision.py` calls Gemini through the `google-genai` Interactions API with a
  JSON schema and 0–1000 bounding boxes. `app/services/geometry/` builds the cradle with manifold3d (watertight
  booleans) and writes binary STL and the 1:1 SVG cardboard template. `data/*.json` is the curated component,
  item, project and Oakville venue database. Inventory lives in SQLite under `data/runtime/`.
- Contracts: `backend/app/models.py` mirrors `frontend/src/api/types.ts`. Build notes: `docs/SPEC.md`.

## Data honesty

- Suggested uses are labelled **Potential use**. No venue has asked for a device.
- A venue shows "accepts donations" or "requesting a device" only when a cited source says so.
- Community requests in the reverse view are **Sample requests** made up for the demo.
- Venue facts carry their source link and the date they were checked; hours and accepted items change.
