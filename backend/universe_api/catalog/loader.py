"""Turns the hand-edited YAML files into a validated, fully positioned Catalog."""

from datetime import date
from functools import lru_cache
from pathlib import Path
from typing import Any

import yaml

from .. import config
from . import astrometry as astro
from .models import Body, Catalog, StarSystem

EPOCH = date(2026, 12, 23)


def _place(raw: dict[str, Any], parent: Body | None) -> astro.Vec3:
    orbit = raw.get("orbit")
    if not orbit:
        return (0.0, 0.0, 0.0)
    if "planet" in orbit:
        return astro.planet_position_km(orbit["planet"], EPOCH)
    radius = orbit["a_km"] if "a_km" in orbit else orbit["a_au"] * astro.KM_PER_AU
    pole = parent.pole if parent else (0.0, 0.0, 1.0)
    offset = astro.circular_orbit_km(radius, orbit.get("phase", 0), orbit.get("inclination", 0), pole)
    origin = parent.position_km if parent else (0.0, 0.0, 0.0)
    return astro.combine((1, origin), (1, offset))


def _pole(raw: dict[str, Any], parent: Body | None, toward: astro.Vec3) -> astro.Vec3:
    if "pole" in raw:
        return astro.direction(*raw["pole"])
    if "inclination" in raw:
        return astro.disk_pole(toward, raw["inclination"], raw.get("pa", 0))
    if parent:
        return parent.pole
    # Worlds with an unknown axis get a gentle tilt, which also shows rings and disks well.
    return astro.unit((0.25, -0.12, 1.0))


def _load_system(raw: dict[str, Any]) -> tuple[StarSystem, list[Body]]:
    head = raw["system"]
    toward = astro.direction(head["ra"], head["dec"])
    distance = float(head["distance_ly"])
    system = StarSystem(
        id=head["id"], name=head["name"], distance_ly=distance, position_ly=astro.combine((distance, toward))
    )
    bodies: dict[str, Body] = {}
    for item in raw["bodies"]:
        parent = bodies[item["parent"]] if "parent" in item else None
        radius = item["radius_km"] if "radius_km" in item else item["radius_ly"] * astro.KM_PER_LY
        bodies[item["id"]] = Body(
            id=item["id"],
            name=item["name"],
            kind=item["kind"],
            system=system.id,
            parent=item.get("parent"),
            radius_km=radius,
            position_km=_place(item, parent),
            pole=_pole(item, parent, toward),
            day_hours=item.get("day_hours", 24),
            appearance=item.get("appearance", {}),
            description=item["description"],
            facts={k: str(v) for k, v in item.get("facts", {}).items()},
        )
    return system, list(bodies.values())


def load_catalog(directory: Path) -> Catalog:
    systems: list[StarSystem] = []
    bodies: list[Body] = []
    for path in sorted(directory.glob("*.yaml")):
        document = yaml.safe_load(path.read_text(encoding="utf-8"))
        for raw in document.get("systems", [document]):
            system, members = _load_system(raw)
            systems.append(system)
            bodies.extend(members)
    return Catalog(epoch=EPOCH.isoformat(), systems=systems, bodies=bodies)


@lru_cache
def get_catalog() -> Catalog:
    return load_catalog(config.CATALOG_DIR)
