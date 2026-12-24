"""Coordinate maths. All output is equatorial J2000 cartesian: +x vernal equinox, +z north."""

from datetime import date
from math import cos, radians, sin, sqrt

KM_PER_AU = 149_597_870.7
KM_PER_LY = 9.4607304725808e12
OBLIQUITY = radians(23.43928)

Vec3 = tuple[float, float, float]

# JPL approximate elements (J2000): a[AU], e, i, mean longitude, longitude of perihelion,
# ascending node [deg], and mean-longitude rate [deg/century].
ELEMENTS: dict[str, tuple[float, ...]] = {
    "mercury": (0.38709927, 0.20563593, 7.00497902, 252.25032350, 77.45779628, 48.33076593, 149472.67411175),
    "venus": (0.72333566, 0.00677672, 3.39467605, 181.97909950, 131.60246718, 76.67984255, 58517.81538729),
    "earth": (1.00000261, 0.01671123, 0.0, 100.46457166, 102.93768193, 0.0, 35999.37244981),
    "mars": (1.52371034, 0.09339410, 1.84969142, -4.55343205, -23.94362959, 49.55953891, 19140.30268499),
    "ceres": (2.7675, 0.0758, 10.593, 153.9, 153.9, 80.3, 7818.0),
    "jupiter": (5.20288700, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909, 3034.74612775),
    "saturn": (9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448, 1222.49362201),
    "uranus": (19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.95427630, 74.01692503, 428.48202785),
    "neptune": (30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574, 218.45945325),
    "pluto": (39.48211675, 0.24882730, 17.14001206, 238.92903833, 224.06891629, 110.30393684, 145.20780515),
}


def unit(v: Vec3) -> Vec3:
    n = sqrt(sum(c * c for c in v))
    return (v[0] / n, v[1] / n, v[2] / n)


def cross(a: Vec3, b: Vec3) -> Vec3:
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def combine(*terms: tuple[float, Vec3]) -> Vec3:
    return tuple(sum(k * v[i] for k, v in terms) for i in range(3))  # type: ignore[return-value]


def direction(ra_deg: float, dec_deg: float) -> Vec3:
    ra, dec = radians(ra_deg), radians(dec_deg)
    return (cos(dec) * cos(ra), cos(dec) * sin(ra), sin(dec))


def planet_position_km(name: str, when: date) -> Vec3:
    """Heliocentric position from mean elements: good to a fraction of a degree."""
    a, e, inc, lon, peri, node, rate = ELEMENTS[name]
    centuries = (when - date(2000, 1, 1)).days / 36525
    mean = radians((lon + rate * centuries - peri) % 360)
    ecc = mean
    for _ in range(12):
        ecc -= (ecc - e * sin(ecc) - mean) / (1 - e * cos(ecc))
    x, y = a * (cos(ecc) - e), a * sqrt(1 - e * e) * sin(ecc)
    w, o, i = radians(peri - node), radians(node), radians(inc)
    xh = (cos(w) * cos(o) - sin(w) * sin(o) * cos(i)) * x + (-sin(w) * cos(o) - cos(w) * sin(o) * cos(i)) * y
    yh = (cos(w) * sin(o) + sin(w) * cos(o) * cos(i)) * x + (-sin(w) * sin(o) + cos(w) * cos(o) * cos(i)) * y
    zh = sin(w) * sin(i) * x + cos(w) * sin(i) * y
    return (
        xh * KM_PER_AU,
        (cos(OBLIQUITY) * yh - sin(OBLIQUITY) * zh) * KM_PER_AU,
        (sin(OBLIQUITY) * yh + cos(OBLIQUITY) * zh) * KM_PER_AU,
    )


def circular_orbit_km(radius_km: float, phase_deg: float, inclination_deg: float, pole: Vec3) -> Vec3:
    """A point on a circular orbit inclined to the equator that `pole` defines."""
    u = unit(cross(pole, (1.0, 0.0, 0.0) if abs(pole[0]) < 0.9 else (0.0, 1.0, 0.0)))
    v = cross(pole, u)
    p, i = radians(phase_deg), radians(inclination_deg)
    return combine((radius_km * cos(p), u), (radius_km * sin(p) * cos(i), v), (radius_km * sin(p) * sin(i), pole))


def disk_pole(toward: Vec3, inclination_deg: float, position_angle_deg: float) -> Vec3:
    """Rotation axis of a galaxy from how it looks in our sky."""
    east = unit(cross((0.0, 0.0, 1.0), toward))
    north = cross(toward, east)
    pa, i = radians(position_angle_deg), radians(inclination_deg)
    minor = combine((cos(pa), east), (-sin(pa), north))
    return unit(combine((-cos(i), toward), (sin(i), minor)))


