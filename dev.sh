#!/usr/bin/env bash
# Starts the FastAPI backend (:8000) and the Vite dev server (:5173) together.
# Ctrl+C stops both. First run installs dependencies.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"

if [ ! -d "$ROOT/backend/.venv" ]; then (cd "$ROOT/backend" && uv sync); fi
if [ ! -d "$ROOT/frontend/node_modules" ]; then (cd "$ROOT/frontend" && npm install); fi

(cd "$ROOT/backend" && uv run uvicorn app.main:app --reload --port 8000) &
BACKEND=$!
trap 'kill $BACKEND 2>/dev/null' EXIT INT TERM

cd "$ROOT/frontend" && npm run dev
