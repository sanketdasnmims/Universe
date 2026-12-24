"""Prepares planet maps from public NASA/USGS sources (see docs/CREDITS.md).

Run: python -m universe_api.pipeline.textures --maps DIR --earth DIR --moon FILE
Fills the gaps that spacecraft never photographed and isolates city lights.
"""

import argparse
from pathlib import Path

import cv2
import numpy as np

from .. import config


def fill_gaps(image: np.ndarray, threshold: int = 14) -> np.ndarray:
    """Mirrors terrain from the other hemisphere into no-data areas, matched in tone and feathered."""
    gap = (image.max(axis=2) < threshold).astype(np.uint8)
    gap = cv2.morphologyEx(gap, cv2.MORPH_OPEN, np.ones((9, 9), np.uint8))
    if not gap.any():
        return image
    gap = cv2.dilate(gap, np.ones((15, 15), np.uint8))
    small = cv2.resize(image, (512, 256), interpolation=cv2.INTER_AREA)
    small_gap = cv2.resize(gap, (512, 256), interpolation=cv2.INTER_NEAREST)
    base = cv2.GaussianBlur(cv2.inpaint(small, small_gap, 5, cv2.INPAINT_TELEA), (0, 0), 6)
    base = cv2.resize(base, image.shape[1::-1], interpolation=cv2.INTER_CUBIC).astype(np.float32)
    donor = np.roll(image[::-1], image.shape[1] // 2, axis=1).astype(np.float32)
    donor_gap = np.roll(gap[::-1], image.shape[1] // 2, axis=1)[..., None]
    detail = (donor - cv2.GaussianBlur(donor, (0, 0), 24)) * (1 - donor_gap)
    alpha = cv2.GaussianBlur(gap.astype(np.float32), (0, 0), 7)[..., None]
    return np.clip(image * (1 - alpha) + (base + detail) * alpha, 0, 255).astype(np.uint8)


def city_lights(night: np.ndarray) -> np.ndarray:
    """The night map has a blue moonlit base; what is redder than that base is electric light."""
    b, r = (night[..., i].astype(np.float32) for i in (0, 2))
    lights = np.clip((r - 0.45 * b - 6) * 1.7, 0, 255)
    return np.clip(lights, 0, 255).astype(np.uint8)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--maps", type=Path, required=True)
    parser.add_argument("--earth", type=Path, required=True)
    parser.add_argument("--clouds", type=Path, required=True)
    parser.add_argument("--moon", type=Path, required=True)
    args = parser.parse_args()
    out = config.PUBLIC_DIR / "textures"
    out.mkdir(parents=True, exist_ok=True)

    def save(name: str, image: np.ndarray, quality: int = 88) -> None:
        cv2.imwrite(str(out / name), image, [cv2.IMWRITE_JPEG_QUALITY, quality])

    for body in ("mercury", "mars", "jupiter", "io", "europa", "ganymede", "callisto", "triton"):
        save(f"{body}.jpg", fill_gaps(cv2.imread(str(args.maps / f"{body}-2k.jpg"))))
    save("moon.jpg", cv2.imread(str(args.moon)), 85)
    save("earth.jpg", cv2.imread(str(args.earth / "earth-blue-marble.jpg")), 90)
    save("earth_height.jpg", cv2.imread(str(args.earth / "earth-topology.png"), cv2.IMREAD_GRAYSCALE), 92)
    save("earth_night.jpg", city_lights(cv2.imread(str(args.earth / "earth-night.jpg"))))
    clouds = cv2.imread(str(args.clouds), cv2.IMREAD_UNCHANGED)
    grey = clouds[..., 3] if clouds.ndim == 3 and clouds.shape[2] == 4 else cv2.cvtColor(clouds, cv2.COLOR_BGR2GRAY)
    save("earth_clouds.jpg", grey, 82)


if __name__ == "__main__":
    main()
