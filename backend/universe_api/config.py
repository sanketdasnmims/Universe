"""Paths and settings. Everything overridable by environment variable lives here."""

import os
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_DIR = BACKEND_DIR.parent
CATALOG_DIR = Path(os.getenv("UNIVERSE_CATALOG_DIR", BACKEND_DIR / "catalog"))
PUBLIC_DIR = Path(os.getenv("UNIVERSE_PUBLIC_DIR", REPO_DIR / "frontend" / "public"))
LOG_DB = Path(os.getenv("UNIVERSE_LOG_DB", BACKEND_DIR / "flight_log.sqlite3"))
CORS_ORIGINS = os.getenv("UNIVERSE_CORS_ORIGINS", "http://localhost:5173").split(",")
