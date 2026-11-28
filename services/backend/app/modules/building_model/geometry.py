"""Integer millimetre geometry. Must stay behaviourally identical to the TypeScript module."""
import math
from collections.abc import Sequence

MAX_COORD_MM = 10_000_000
MAX_VERTICES = 1000

Point = tuple[float, float]


class GeometryError(ValueError):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def is_valid_point(p: Point) -> bool:
    # the range check comes first: huge integers cannot be converted to float
    return all(abs(v) <= MAX_COORD_MM and v == int(v) for v in p)


def _cross(o, a, b) -> int:
    return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])


def _on_segment(a, b, p) -> bool:
    return (
        _cross(a, b, p) == 0
        and min(a[0], b[0]) <= p[0] <= max(a[0], b[0])
        and min(a[1], b[1]) <= p[1] <= max(a[1], b[1])
    )


def _segments_touch(a, b, c, d) -> bool:
    d1, d2, d3, d4 = _cross(c, d, a), _cross(c, d, b), _cross(a, b, c), _cross(a, b, d)
    if (d1 > 0 > d2 or d1 < 0 < d2) and (d3 > 0 > d4 or d3 < 0 < d4):
        return True
    return (
        _on_segment(c, d, a) or _on_segment(c, d, b)
        or _on_segment(a, b, c) or _on_segment(a, b, d)
    )


def _twice_signed_area(ring) -> int:
    return sum(_cross(ring[0], ring[i], ring[i + 1]) for i in range(1, len(ring) - 1))


def validate_polygon(points: Sequence[Point]) -> list[tuple[int, int]]:
    """Return the ring as integers, or raise GeometryError if it is not a simple polygon."""
    n = len(points)
    if n < 3:
        raise GeometryError("too_few_points")
    if n > MAX_VERTICES:
        raise GeometryError("too_many_points")
    if not all(is_valid_point(p) for p in points):
        raise GeometryError("invalid_coordinate")
    ring = [(int(x), int(y)) for x, y in points]
    if len(set(ring)) != n:
        raise GeometryError("duplicate_point")
    for i in range(n):
        a, b, c = ring[i], ring[(i + 1) % n], ring[(i + 2) % n]
        if _on_segment(a, b, c) or _on_segment(b, c, a):
            raise GeometryError("self_intersection")
        for j in range(i + 2, n):
            if i == 0 and j == n - 1:
                continue
            if _segments_touch(a, b, ring[j], ring[(j + 1) % n]):
                raise GeometryError("self_intersection")
    if _twice_signed_area(ring) == 0:
        raise GeometryError("zero_area")
    return ring


def polygon_twice_area_mm2(points: Sequence[Point]) -> int:
    return abs(_twice_signed_area(validate_polygon(points)))


def polygon_perimeter_mm(points: Sequence[Point]) -> float:
    ring = validate_polygon(points)
    return math.fsum(math.dist(p, ring[(i + 1) % len(ring)]) for i, p in enumerate(ring))
