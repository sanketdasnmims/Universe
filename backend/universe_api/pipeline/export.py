"""Builds the static data the frontend ships with. Run: python -m universe_api.pipeline.export

  catalog.json   the validated catalogue (lets the simulator run without the API)
  stars.bin      real stars:   float32 x, y, z [ly], absolute magnitude, B-V colour
  galaxies.bin   background galaxies in a clustered cosmic web: float32 x, y, z in [0, 1), size, tint
"""

import argparse
import csv
import gzip
from pathlib import Path

import numpy as np

from .. import config
from ..catalog.loader import get_catalog

LY_PER_PARSEC = 3.261563777
STAR_COUNT = 40_000


def export_catalog(out: Path) -> None:
    (out / "catalog.json").write_text(get_catalog().model_dump_json(), encoding="utf-8")


def export_stars(source: Path, out: Path) -> None:
    """Keeps the stars that look brightest from Earth, plus everything intrinsically brilliant nearby."""
    opener = gzip.open if source.suffix == ".gz" else open
    rows = []
    with opener(source, "rt", encoding="utf-8") as handle:
        for row in csv.DictReader(handle):
            distance = float(row["dist"])
            if 0 < distance < 100_000:  # the catalogue uses 100000 for "unknown"
                xyz = [float(row[k]) * LY_PER_PARSEC for k in "xyz"]
                rows.append((float(row["mag"]), *xyz, float(row["absmag"]), float(row["ci"] or 0.6)))
    stars = np.array(sorted(rows)[:STAR_COUNT], dtype="<f4")[:, 1:]
    stars.tofile(out / "stars.bin")


def export_galaxies(out: Path, count: int = 24_000, nodes: int = 260) -> None:
    """A toy cosmic web: clusters joined to their neighbours by filaments, tiling at the box edge."""
    rng = np.random.default_rng(1929)
    centres = rng.random((nodes, 3))
    delta = centres[:, None] - centres[None]
    delta -= np.round(delta)
    order = np.argsort((delta**2).sum(-1), axis=1)[:, 1:4]
    start = rng.integers(0, nodes, count)
    end = order[start, rng.integers(0, 3, count)]
    along = np.where(rng.random(count) < 0.45, rng.exponential(0.05, count), rng.random(count))[:, None]
    position = centres[start] - delta[start, end] * along + rng.normal(0, 0.006, (count, 3))
    field = rng.random(count) < 0.12
    position[field] = rng.random((int(field.sum()), 3))
    size = rng.lognormal(0, 0.45, (count, 1))
    tint = rng.random((count, 1))
    np.hstack([position % 1, size, tint]).astype("<f4").tofile(out / "galaxies.bin")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--stars", type=Path, help="HYG star catalogue CSV; leave out to keep the current stars.bin")
    args = parser.parse_args()
    out = config.PUBLIC_DIR / "data"
    out.mkdir(parents=True, exist_ok=True)
    export_catalog(out)
    export_galaxies(out)
    if args.stars:
        export_stars(args.stars, out)
    print(f"Wrote {', '.join(sorted(p.name for p in out.iterdir()))} to {out}")


if __name__ == "__main__":
    main()
