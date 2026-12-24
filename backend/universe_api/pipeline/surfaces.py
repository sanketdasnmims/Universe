"""Packs photo-scanned CC0 materials for the ground you walk on (see docs/CREDITS.md).

Run: python -m universe_api.pipeline.surfaces --playcanvas DIR --terrain3d DIR --three DIR

Each material becomes two images: <name>_color, its colour divided by its own average so a world can
supply the tint, and <name>_relief, holding normal x, normal y and roughness.
"""

import argparse
from pathlib import Path

import cv2
import numpy as np

from .. import config

SIZE = 1024


def read(path: Path) -> np.ndarray:
    image = cv2.imread(str(path), cv2.IMREAD_UNCHANGED).astype(np.float32) / 255
    return image if image.ndim == 3 else np.repeat(image[..., None], 3, axis=2)


def neutral(colour: np.ndarray, keep_hue: float = 0.35) -> np.ndarray:
    """Average becomes mid grey; a little of the original hue variation survives."""
    linear = colour[..., :3] ** 2.2
    grey = linear.mean(axis=2, keepdims=True)
    varied = grey / grey.mean() * (1 - keep_hue) + linear / linear.mean(axis=(0, 1)) * keep_hue
    return np.clip(varied * 0.5, 0, 1)


def normal_from(height: np.ndarray, strength: float) -> np.ndarray:
    dx = np.roll(height, -1, 1) - np.roll(height, 1, 1)
    dy = np.roll(height, -1, 0) - np.roll(height, 1, 0)
    n = np.dstack([-dx * strength, dy * strength, np.ones_like(dx)])
    return n / np.linalg.norm(n, axis=2, keepdims=True) * 0.5 + 0.5


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    for name in ("playcanvas", "terrain3d", "three"):
        parser.add_argument(f"--{name}", type=Path, required=True)
    args = parser.parse_args()
    play = args.playcanvas / "examples/assets/textures"
    terrain = args.terrain3d / "project/demo/assets/textures"
    ice = args.three / "examples/textures/ambientcg/Ice002_1K-JPG"
    out = config.PUBLIC_DIR / "textures" / "surface"
    out.mkdir(parents=True, exist_ok=True)

    def rgb(path: Path) -> np.ndarray:
        return read(path)[..., 2::-1]

    trail = rgb(play / "rocky_trail_diff_1k.jpg")
    trail_height = cv2.GaussianBlur(trail.mean(axis=2), (0, 0), 1.0)
    strata = read(terrain / "rock023_nrm_rgh.png")
    sets = {
        "sand": (
            rgb(play / "ground092c/color.webp"),
            rgb(play / "ground092c/normal.webp"),
            read(play / "ground092c/roughness.webp")[..., 0],
        ),
        "gravel": (trail, normal_from(trail_height, 5.0), 0.8 + 0.2 * (1 - trail.mean(axis=2))),
        "rock": (
            rgb(play / "terrain/rock_face_03_diff_1k.jpg"),
            rgb(play / "terrain/rock_face_03_nor_1k.jpg"),
            np.full((SIZE, SIZE), 0.82, np.float32),
        ),
        "strata": (rgb(terrain / "rock023_alb_ht.png"), strata[..., 2::-1], strata[..., 3]),
        "ice": (
            rgb(ice.with_name(ice.name + "_Color.jpg")),
            rgb(ice.with_name(ice.name + "_NormalGL.jpg")),
            read(ice.with_name(ice.name + "_Roughness.jpg"))[..., 0],
        ),
    }
    for name, (colour, normal, rough) in sets.items():
        relief = np.dstack([normal[..., 0], normal[..., 1], rough])
        for suffix, data in (("color", neutral(colour)), ("relief", relief)):
            image = (np.clip(data, 0, 1) * 255).round().astype(np.uint8)[..., ::-1]
            cv2.imwrite(str(out / f"{name}_{suffix}.webp"), image, [cv2.IMWRITE_WEBP_QUALITY, 90])


if __name__ == "__main__":
    main()
