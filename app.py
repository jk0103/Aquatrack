"""Vercel's entry point for the API: the FastAPI app, found at this default path.

The package lives under src/ and Vercel's documentation does not say that a project is
installed as a package, so the folder is put on the import path here. Nothing else belongs
in this file: the app, its settings and its checks are in aquatrack.api.main.
Locally the API is still started as `uvicorn aquatrack.api.main:app`.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "src"))

from aquatrack.api.main import app  # noqa: E402

__all__ = ["app"]
