"""Test setup: an isolated runtime dir and no real Gemini key, ever.

Set before any `app` import: python-dotenv never overrides variables that already
exist, so these empty values also shadow a real key in backend/.env.
"""

import os
import tempfile

os.environ["GEMINI_API_KEY"] = ""
os.environ["GOOGLE_API_KEY"] = ""
os.environ["RECIRCUIT_RUNTIME_DIR"] = tempfile.mkdtemp(prefix="recircuit-test-")

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402


@pytest.fixture()
def client():
    from app.main import app

    with TestClient(app) as c:
        yield c
