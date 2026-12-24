import pytest
from fastapi.testclient import TestClient

from universe_api.main import create_app


@pytest.fixture
def client(tmp_path):
    return TestClient(create_app(tmp_path / "log.sqlite3"))


def test_catalog_and_lookup(client):
    assert client.get("/api/health").json()["status"] == "ok"
    assert len(client.get("/api/catalog").json()["bodies"]) > 50
    assert client.get("/api/bodies/saturn").json()["name"] == "Saturn"
    assert client.get("/api/bodies/krypton").status_code == 404


def test_search_filters_by_name_and_kind(client):
    found = client.get("/api/bodies", params={"q": "sag", "kind": "black_hole"}).json()
    assert [b["id"] for b in found] == ["sagittarius-a"]


def test_flight_log_round_trip(client):
    assert client.post("/api/log", json={"body_id": "mars", "distance_ly": 1e-5}).status_code == 201
    assert client.post("/api/log", json={"body_id": "krypton", "distance_ly": 1}).status_code == 404
    assert [e["body_id"] for e in client.get("/api/log").json()] == ["mars"]
