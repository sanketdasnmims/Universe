"""Domain models: what the rest of the system may assume about the universe."""

from typing import Any, Literal

from pydantic import BaseModel, Field, model_validator

Vec3 = tuple[float, float, float]
Kind = Literal["star", "planet", "moon", "station", "neutron_star", "black_hole", "nebula", "galaxy", "wormhole"]


class StarSystem(BaseModel):
    """A reference frame. Bodies are placed in km around `position_ly`, which keeps
    both a docking port and a galaxy a billion light-years away numerically exact."""

    id: str
    name: str
    distance_ly: float = Field(ge=0)
    position_ly: Vec3


class Body(BaseModel):
    id: str
    name: str
    kind: Kind
    system: str
    parent: str | None = None
    radius_km: float = Field(gt=0)
    position_km: Vec3
    pole: Vec3
    day_hours: float = 24
    appearance: dict[str, Any] = {}
    description: str
    facts: dict[str, str] = {}


class Catalog(BaseModel):
    epoch: str
    systems: list[StarSystem]
    bodies: list[Body]

    @model_validator(mode="after")
    def check_references(self) -> "Catalog":
        ids = [b.id for b in self.bodies]
        if len(set(ids)) != len(ids):
            raise ValueError("duplicate body id")
        systems = {s.id for s in self.systems}
        for body in self.bodies:
            if body.system not in systems:
                raise ValueError(f"{body.id}: unknown system {body.system}")
            if body.parent and body.parent not in ids:
                raise ValueError(f"{body.id}: unknown parent {body.parent}")
            for link in ("exit", "faces"):
                if link in body.appearance and body.appearance[link] not in ids:
                    raise ValueError(f"{body.id}: unknown {link} {body.appearance[link]}")
        return self
