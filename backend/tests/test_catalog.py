from math import dist, sqrt

import pytest

from universe_api.catalog.astrometry import KM_PER_AU, direction, disk_pole
from universe_api.catalog.loader import get_catalog
from universe_api.catalog.models import Catalog


def body(body_id):
    return next(b for b in get_catalog().bodies if b.id == body_id)


def test_poles_are_unit_vectors():
    for b in get_catalog().bodies:
        assert sqrt(sum(c * c for c in b.pole)) == pytest.approx(1)


@pytest.mark.parametrize("planet,low,high", [("mercury", 0.30, 0.47), ("earth", 0.98, 1.02), ("neptune", 29.8, 30.4)])
def test_planets_sit_at_their_real_distance(planet, low, high):
    assert low < dist(body(planet).position_km, (0, 0, 0)) / KM_PER_AU < high


def test_december_earth_is_on_the_solstice_side():
    # Near 21 December the Sun stands at RA 18h, so Earth is at RA 6h (+y).
    x, y, _ = body("earth").position_km
    assert y > 0 and abs(x) < 0.1 * y


def test_moon_orbits_earth():
    assert dist(body("moon").position_km, body("earth").position_km) == pytest.approx(384_400, rel=1e-6)


def test_edge_on_galaxy_axis_is_across_the_line_of_sight():
    toward = direction(30, 40)
    axis = disk_pole(toward, 90, 20)
    assert sum(a * b for a, b in zip(axis, toward, strict=True)) == pytest.approx(0, abs=1e-9)


def test_duplicate_ids_are_rejected():
    data = get_catalog().model_dump()
    data["bodies"].append(data["bodies"][0])
    with pytest.raises(ValueError, match="duplicate"):
        Catalog.model_validate(data)


def test_wormholes_link_back_to_each_other():
    gates = [b for b in get_catalog().bodies if b.kind == "wormhole"]
    assert len(gates) == 8
    for gate in gates:
        assert body(gate.appearance["exit"]).appearance["exit"] == gate.id
