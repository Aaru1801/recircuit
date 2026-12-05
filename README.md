# ReCircuit

Turn old electronics into something your city can use. Point a camera at an old wired mouse, find the scroll
wheel, prove it still works, generate a 3D-printable (or cardboard) housing that turns it into a **dial**, and
plug it into a laptop so anyone can turn the wheel to explore a map of **Oakville**.

## Hack the Ridge 2026 · City Sustainability

ReCircuit helps school eco-clubs and community makers keep working electronics in use. The example is one old
USB mouse. Reuse its board, scroll wheel, and cable as a physical control for a shared Oakville map. The
prototype shows how to make a new use for a device before routing anything left over to local collection.

### Project Fair walkthrough

The judging outline allows 3½ minutes to present and 1½ minutes for questions. Bring the app on a laptop
with a wired mouse to the gym.

1. **Find a device worth reusing.** Open **Scan** and choose **Try the sample scan** or upload a photo of
   your mouse. Select the wheel. Explain that the sample is a render, and the photo identifies a candidate
   part. The live test checks whether your mouse works.
2. **Prove the input works.** Open **Test**, start the scroll test, and turn the real wheel until all five
   targets register. Confirm that you used that wheel and save the test to inventory.
3. **Build with what you have.** Choose the **City map dial** in **Build**. Switch on **No 3D printer** for
   the cardboard option. The estimated build time is 45 minutes and the additional material cost can be
   CA$0 with reused cardboard and tape on hand. The printed option estimates CA$0.60–1.50 in filament,
   assuming access to a printer. Both reuse the intact USB assembly without soldering or new firmware.
4. **Show the custom fit.** In **Workbench**, open **Make the cradle** and change a dimension you have
   measured. Show the preview update, then export the 1:1 cardboard template. The camera can orbit with
   one hand or zoom and pan with two. Pointer controls work with the camera off.
5. **Hand over the dial.** In **City**, choose a potential use such as a shared local-history map at
   Oakville Public Library. Open the demo and let a judge turn the wheel. Show the drop-off layer in
   **City** for electronics that cannot be reused. The venue is a proposed use. The demo connects a
   saved wheel test, a custom housing, and an Oakville map you can control.

Install dependencies before the fair and run [the one-server setup](#one-server-mode-for-the-venue-laptop).
The sample scan works without a Gemini key. If online map tiles are unavailable, the dial view still shows
the selected site and responds to the wheel.

Devpost asks for a GitHub repository containing all project code by **5:30 p.m. EST on December 5**.
The event requires programming during the hackathon. Give the judges access to the repository you
submit. [Submission format](https://hack-the-ridge-2026.devpost.com/#challenge-requirements)
[Rules](https://hack-the-ridge-2026.devpost.com/rules)
[Deadline](https://hack-the-ridge-2026.devpost.com/details/dates)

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
