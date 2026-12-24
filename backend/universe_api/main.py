"""Application factory. Run with: uvicorn universe_api.main:app --reload"""

from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles

from . import config
from .api.routes import router
from .flight_log import FlightLog


def create_app(log_db: Path = config.LOG_DB) -> FastAPI:
    app = FastAPI(title="Universe API", version="1.0.0")
    app.state.flight_log = FlightLog(log_db)
    app.add_middleware(CORSMiddleware, allow_origins=config.CORS_ORIGINS, allow_methods=["*"], allow_headers=["*"])
    app.add_middleware(GZipMiddleware, minimum_size=1000)
    app.include_router(router)

    # In production one process can serve the built frontend too.
    dist = config.REPO_DIR / "frontend" / "dist"
    if dist.is_dir():
        app.mount("/", StaticFiles(directory=dist, html=True), name="frontend")
    return app


app = create_app()
