
# ReCircuit ♻️

**Give old electronics a second life.**

ReCircuit is an AI-powered e-waste recovery and community reuse platform that helps people discover what their discarded electronics can become.

Instead of treating every broken or unwanted device as waste, ReCircuit helps users identify reusable components, test whether they still work, discover projects they can build with recovered parts, and connect remaining electronics with local recycling facilities.

**Scan it. Test it. Rebuild it. Put it to use.**

---

## The Problem

Electronic waste is one of the fastest-growing waste streams in the world. Many discarded devices still contain functional components that could be reused in other applications, but identifying, testing, and repurposing those components can be difficult.

At the same time, schools, makerspaces, community organizations, and local facilities often have useful projects that could benefit from recovered electronics.

ReCircuit aims to connect these two sides of the problem.

## What ReCircuit Does

ReCircuit takes users through a complete electronics recovery and reuse workflow.

### 1. Scan: Understand what you have

Use your camera or upload a photograph of an electronic device. ReCircuit uses Google's Gemini AI to identify the device, recognize visible components, and explain their potential functions.

- Identify electronic devices and visible components.
- Explore what individual components do.
- Understand which components may be worth recovering.
- View additional components that are likely inside the device.
- Receive appropriate collection guidance for devices requiring hazardous disassembly.

### 2. Test: Verify what still works

Identifying a component is only the beginning. ReCircuit helps users verify whether recovered components are functional.

The testing interface provides interactive checks for supported components, allowing users to record their results and save working components to a reusable inventory.

Our demonstration uses a USB mouse:

- Test the scroll wheel using five on-screen targets.
- Verify that the physical input registers correctly.
- Optionally test mouse clicks.
- Save successful test results to inventory.

### 3. Build: Discover what you can create

ReCircuit turns recovered components into potential building materials.

Based on the user's inventory, ReCircuit recommends up to three projects, considering:

- Available recovered components.
- Additional materials required.
- Estimated material costs.
- Required tools.
- Build time and difficulty.
- Local community applications.
- A way to verify that the finished project works.

Users can also apply practical constraints:

- No soldering.
- No 3D printer.
- Only use components already owned.

### 4. Workbench: Design and customize

Turn a project idea into something you can actually build.

ReCircuit includes an interactive 3D workbench that lets users explore project assemblies, follow construction steps, and customize designs.

Features include:

- Interactive 3D models with exploded views.
- Step-by-step assembly guidance.
- Component highlighting and parts lists.

**Hands-free interaction:** Use MediaPipe hand tracking to orbit, pan, and zoom around the 3D model using hand gestures.

### 5. City: Connect reuse with community needs

ReCircuit extends beyond individual projects by connecting recovered electronics with potential community applications.

The Oakville-based interactive map includes three main layers:

- **Community applications:** Explore potential locations and uses for completed projects.
- **Build and test locations:** Find places where projects could be developed or demonstrated.
- **E-waste collection:** Find local facilities and collection points for electronics that cannot be reused.

ReCircuit also includes a reverse discovery mode. Instead of starting with an electronic component, users can start with a community need and discover what recovered materials could help address it.

Venue information includes source links to help users verify details.

### 6. Demo: Put the entire process together

The demonstration interface brings the entire workflow together.

Using the recovered USB mouse assembly, users can control an interactive Oakville map with the physical scroll wheel.

The demonstration connects:

1. The original scanned device.
2. The identified and tested component.
3. The customized 3D housing.
4. The completed physical input device.
5. A potential real-world community application.

It demonstrates how an otherwise discarded electronic device can become something useful again.

---

## Technology Stack

ReCircuit combines AI, computer vision, 3D modeling, and interactive mapping into one application.

| Component | Technology |
|---|---|
| Frontend | React 19, TypeScript |
| Build tooling | Vite |
| Backend | Python, FastAPI |
| AI and vision | Google Gemini API |
| 3D visualization | React Three Fiber |
| 3D geometry | manifold3d |
| Mapping | MapLibre GL |
| Map tiles | OpenFreeMap |
| Hand tracking | MediaPipe Hand Landmarker |
| State management | Zustand |
| Database | SQLite |
| CAD exports | Binary STL, SVG |

### Architecture

**Frontend (`frontend/`)**

The React application handles the user interface, interactive 3D workbench, mapping, camera interactions, and local session state.

**Backend (`backend/`)**

The FastAPI application handles API requests, AI-powered image analysis, project recommendations, inventory operations, and geometry generation.

**Geometry (`backend/app/services/geometry/`)**

The geometry service generates customizable 3D cradle designs using manifold3d and exports watertight STL models and 1:1 SVG cardboard templates.

**Data (`backend/data/`)**

Contains curated component, device, project, and Oakville venue information.

**Database (`backend/data/runtime/`)**

Stores component inventory and test results using SQLite.

Additional development documentation is available in `docs/SPEC.md`.

---

## Getting Started

### Requirements

- Python environment managed with [uv](https://docs.astral.sh/uv/).
- Node.js 22.22 or newer.
- npm.
- A Google Gemini API key for AI-powered scanning (optional).
- Internet connection for online map tiles and external AI services.

### Installation

Clone the repository:

```bash
git clone https://github.com/Aaru1801/recircuit.git
cd recircuit
```

Install backend dependencies:

```bash
cd backend
uv sync
cd ..
```

Install frontend dependencies:

```bash
cd frontend
npm install
cd ..
```

### Start the application

From the repository root, run:

```bash
./dev.sh
```

This starts:

- FastAPI backend at `http://localhost:8000`
- Vite frontend at `http://localhost:5173`

Open the frontend in your browser:

**http://localhost:5173**

Vite automatically proxies `/api` requests to the backend.

---

## AI Configuration

ReCircuit uses Google's Gemini API to analyze uploaded electronics and identify visible components.

To enable AI-powered scanning, create a `.env` file in the backend directory:

```bash
cp backend/.env.example backend/.env
```

Add your Google AI Studio API key:

```env
GEMINI_API_KEY=your_api_key_here
```

Restart the backend after making changes.

The application uses `gemini-4-hydrogen` by default. You can override the model using:

```env
GEMINI_MODEL=your_model_name
GEMINI_FALLBACK_MODEL=gemini-flash-latest
```

**Running without an API key**

ReCircuit can still be explored without a Gemini API key.

Users can:

- Try the bundled sample scan.
- Upload a photograph and manually select the device type.
- Explore the testing, building, workbench, and city features.

---

## Running in One-Server Mode

For demonstrations and deployments where the frontend and backend should run from one server:

Build the frontend:

```bash
cd frontend
npm run build
cd ..
```

Start FastAPI:

```bash
cd backend
uv run uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Open:

`http://localhost:8000`

Other devices on the same Wi-Fi network can access the application using:

`http://<laptop-ip>:8000`

Photo uploads work from mobile devices using the browser's camera upload interface.

**Note:** Live camera preview requires HTTPS or localhost.

---

## Interactive 3D Workbench Controls

The Workbench supports mouse, touch, keyboard, and optional hand tracking.

### Mouse and keyboard

| Input | Action |
|---|---|
| Mouse drag | Orbit |
| Mouse wheel | Zoom |
| Shift + drag | Pan |
| Arrow keys | Orbit |
| Shift + arrow keys | Pan |
| + / - | Zoom |

### Touch

- One finger: Orbit.
- Two fingers: Zoom and pan.

### Hand tracking

1. Open **Workbench**.
2. Select **Enable camera**.
3. Show one or two open hands.
4. Pinch your thumb and index finger to activate control.

**One hand:**

- Move sideways to orbit.
- Move vertically to tilt.

**Two hands:**

- Move hands apart to zoom in.
- Bring hands together to zoom out.
- Move both hands together to pan.

Release the pinch to stop controlling the model.

Hand tracking runs locally in the browser on localhost or HTTPS.

The bundled hand-tracking model is distributed under the [Apache License 2.0](https://github.com/Aaru1801/recircuit/blob/main/frontend/public/models/LICENSE).

Model information: [MediaPipe Hand Landmarker](https://huggingface.co/litert-community/MediaPipe-HandLandmarker-Full)

---

## Running Tests

Backend tests:

```bash
cd backend
uv run pytest -q
```

Frontend production build and lint checks:

```bash
cd frontend
npm run build
npx oxlint
```

---

## Responsible Reuse & Data Accuracy

ReCircuit is designed to encourage responsible electronics reuse rather than unsafe disassembly or unsupported claims.

We follow several principles:

- **Safety first:** Devices involving potentially hazardous disassembly, including lithium batteries, mains-powered components, and CRT displays, are directed toward appropriate collection pathways.
- **Verified functionality:** Components should be tested before being treated as working inventory.
- **Transparent recommendations:** AI-generated identifications and project suggestions are recommendations, not guarantees.
- **Honest community applications:** Suggested applications are labelled as potential uses. No venue is represented as having requested or approved a device unless a cited source supports that claim.
- **Source-backed information:** Venue information includes source links and the date it was checked.
- **Clearly identified examples:** Community requests in the reverse discovery view are labelled as sample requests rather than actual requests from organizations.

Hours, collection policies, and accepted electronics can change. Always verify information with the facility before visiting.

---

## Project Demonstration

Our hackathon demonstration follows one recovered USB mouse through the entire ReCircuit workflow.

The program identified the mouse, broke it down into an exploded view for further insights/navigation, and then suggested what the user could keep and discard safely.

The project demonstrates a simple idea:

**An electronic device doesn't have to reach the end of its useful life just because its original purpose has ended.**

---

## Built at Hack the Ridge 2026

**Theme:** City Sustainability

**Project:** ReCircuit

**Repository:** [github.com/Aaru1801/recircuit](https://github.com/Aaru1801/recircuit)
