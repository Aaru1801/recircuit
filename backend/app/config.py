"""Runtime settings, read once from the environment (and backend/.env if present)."""

from __future__ import annotations

import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BACKEND_DIR / "data"

load_dotenv(BACKEND_DIR / ".env")

VERSION = "0.1.0"


@dataclass(frozen=True)
class Settings:
    gemini_api_key: str | None
    gemini_model: str
    gemini_fallback_model: str
    runtime_dir: Path  # scans, uploaded images and the SQLite inventory live here
    cors_origins: list[str]

    @property
    def gemini_configured(self) -> bool:
        return bool(self.gemini_api_key)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    # The google-genai client reads GOOGLE_API_KEY first when both are set; match that.
    key = os.environ.get("GOOGLE_API_KEY") or os.environ.get("GEMINI_API_KEY") or None
    runtime = Path(os.environ.get("RECIRCUIT_RUNTIME_DIR", DATA_DIR / "runtime"))
    runtime.mkdir(parents=True, exist_ok=True)
    origins = os.environ.get(
        "RECIRCUIT_CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
    )
    return Settings(
        gemini_api_key=key,
        gemini_model=os.environ.get("GEMINI_MODEL", "gemini-4-hydrogen"),
        gemini_fallback_model=os.environ.get("GEMINI_FALLBACK_MODEL", "gemini-flash-latest"),
        runtime_dir=runtime,
        cors_origins=[o.strip() for o in origins.split(",") if o.strip()],
    )
