"""HTTP surface. Routes stay thin: all logic lives in the catalogue and flight log."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from ..catalog.loader import get_catalog
from ..catalog.models import Body, Catalog, Kind
from ..flight_log import Entry, FlightLog, NewEntry

router = APIRouter(prefix="/api")


def flight_log(request: Request) -> FlightLog:
    return request.app.state.flight_log


CatalogDep = Annotated[Catalog, Depends(get_catalog)]
LogDep = Annotated[FlightLog, Depends(flight_log)]


@router.get("/health")
def health(catalog: CatalogDep) -> dict[str, int | str]:
    return {"status": "ok", "bodies": len(catalog.bodies), "systems": len(catalog.systems)}


@router.get("/catalog")
def read_catalog(catalog: CatalogDep) -> Catalog:
    return catalog


@router.get("/bodies")
def search_bodies(catalog: CatalogDep, q: str = "", kind: Kind | None = None) -> list[Body]:
    needle = q.casefold()
    return [b for b in catalog.bodies if needle in b.name.casefold() and kind in (None, b.kind)]


@router.get("/bodies/{body_id}")
def read_body(body_id: str, catalog: CatalogDep) -> Body:
    for body in catalog.bodies:
        if body.id == body_id:
            return body
    raise HTTPException(404, "No such body")


@router.get("/log")
def read_log(log: LogDep, limit: Annotated[int, Query(ge=1, le=500)] = 50) -> list[Entry]:
    return log.recent(limit)


@router.post("/log", status_code=201)
def add_log_entry(entry: NewEntry, log: LogDep, catalog: CatalogDep) -> Entry:
    read_body(entry.body_id, catalog)
    return log.add(entry)
