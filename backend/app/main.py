"""FastAPI application: mounts the API routers and, when built, the frontend."""

from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .config import BACKEND_DIR, VERSION, get_settings
from .models import Health
from .routers import catalog, city, inventory, parts, projects, scan

settings = get_settings()

app = FastAPI(title="ReCircuit API", version=VERSION)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)

app.include_router(scan.router, prefix="/api/scan", tags=["scan"])
app.include_router(inventory.router, prefix="/api/inventory", tags=["inventory"])
app.include_router(projects.router, prefix="/api", tags=["projects"])
app.include_router(parts.router, prefix="/api/parts", tags=["parts"])
app.include_router(city.router, prefix="/api/city", tags=["city"])
app.include_router(catalog.router, prefix="/api/catalog", tags=["catalog"])


@app.get("/api/health", response_model=Health)
def health() -> Health:
    s = get_settings()
    return Health(ok=True, gemini_configured=s.gemini_configured, gemini_model=s.gemini_model, version=VERSION)


# Serve the production frontend build (npm run build) from the same origin, with an
# SPA fallback so client-side routes like /workbench survive a page reload.
DIST = (BACKEND_DIR.parent / "frontend" / "dist").resolve()
if DIST.is_dir():
    if (DIST / "assets").is_dir():
        app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str) -> FileResponse:
        if path.startswith("api/"):
            raise HTTPException(status_code=404)
        candidate = (DIST / path).resolve()
        if path and candidate.is_file() and DIST in candidate.parents:
            return FileResponse(candidate)
        return FileResponse(DIST / "index.html")
