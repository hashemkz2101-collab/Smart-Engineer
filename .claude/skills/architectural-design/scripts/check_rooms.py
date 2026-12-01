#!/usr/bin/env python3
"""Deterministic geometric checks of a room layout. Standard library only.

Rooms must be rectilinear polygons in integer millimetres. Rule values come only from the rules
file, which must name its source, date and jurisdiction. Exit: 0 pass, 1 violations,
2 invalid input, 3 incomplete.
"""
import argparse
import json
import sys
from decimal import Decimal
from itertools import combinations

LIMIT = 10_000_000
MAX_VERTICES = 200
MAX_ROOMS = 200


class InputError(Exception):
    pass


def cross(o, a, b):
    return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])


def on_segment(a, b, p):
    return (cross(a, b, p) == 0 and min(a[0], b[0]) <= p[0] <= max(a[0], b[0])
            and min(a[1], b[1]) <= p[1] <= max(a[1], b[1]))


def touch(a, b, c, d):
    d1, d2, d3, d4 = cross(c, d, a), cross(c, d, b), cross(a, b, c), cross(a, b, d)
    if (d1 > 0 > d2 or d1 < 0 < d2) and (d3 > 0 > d4 or d3 < 0 < d4):
        return True
    return on_segment(c, d, a) or on_segment(c, d, b) or on_segment(a, b, c) or on_segment(a, b, d)


def polygon(raw, name):
    if not isinstance(raw, list) or not 3 <= len(raw) <= MAX_VERTICES:
        raise InputError(f"{name}: needs 3 to {MAX_VERTICES} points")
    ring = []
    for p in raw:
        if (not isinstance(p, list) or len(p) != 2
                or not all(type(v) is int and abs(v) <= LIMIT for v in p)):
            raise InputError(f"{name}: points must be [x, y] integers in millimetres")
        ring.append((p[0], p[1]))
    n = len(ring)
    if len(set(ring)) != n:
        raise InputError(f"{name}: duplicate point")
    for i in range(n):
        a, b, c = ring[i], ring[(i + 1) % n], ring[(i + 2) % n]
        if on_segment(a, b, c) or on_segment(b, c, a):
            raise InputError(f"{name}: edges overlap")
        for j in range(i + 2, n):
            if not (i == 0 and j == n - 1) and touch(a, b, ring[j], ring[(j + 1) % n]):
                raise InputError(f"{name}: self-intersection")
    if twice_area(ring) == 0:
        raise InputError(f"{name}: zero area")
    return ring


def twice_area(ring):
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:] + ring[:1])))


def rectilinear(ring):
    return all(a[0] == b[0] or a[1] == b[1] for a, b in zip(ring, ring[1:] + ring[:1]))


def cells(ring, xs, ys):
    """Grid cells (index pairs) inside a rectilinear ring; exact, using doubled coordinates."""
    inside = set()
    edges = [(a, b) for a, b in zip(ring, ring[1:] + ring[:1]) if a[0] == b[0]]
    for j in range(len(ys) - 1):
        mid_y = ys[j] + ys[j + 1]
        walls = sorted(a[0] for a, b in edges
                       if 2 * min(a[1], b[1]) < mid_y < 2 * max(a[1], b[1]))
        for left, right in zip(walls[::2], walls[1::2]):
            inside.update((i, j) for i in range(len(xs) - 1) if left <= xs[i] < right)
    return inside


def area_of(selected, xs, ys):
    return sum((xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j]) for i, j in selected)


def m2(mm2):
    return float((Decimal(mm2) / Decimal(1_000_000)).quantize(Decimal("0.001")))


def check(layout, rules=None):
    if not isinstance(layout, dict) or layout.get("units") != "mm":
        raise InputError('layout: "units" must be "mm"')
    site = polygon(layout.get("site"), "site")
    raw_rooms = layout.get("rooms")
    if not isinstance(raw_rooms, list) or not 1 <= len(raw_rooms) <= MAX_ROOMS:
        raise InputError(f"layout: needs 1 to {MAX_ROOMS} rooms")
    rooms = []
    for item in raw_rooms:
        if not isinstance(item, dict) or not isinstance(item.get("id"), str) \
                or not isinstance(item.get("type"), str):
            raise InputError("room: needs string id and type")
        ring = polygon(item.get("polygon"), item["id"])
        if not rectilinear(ring):
            raise InputError(f"{item['id']}: only rectilinear rooms are supported")
        rooms.append((item["id"], item["type"], ring))
    if len({r[0] for r in rooms}) != len(rooms):
        raise InputError("room ids must be unique")

    rings = [r[2] for r in rooms] + ([site] if rectilinear(site) else [])
    xs = sorted({p[0] for ring in rings for p in ring})
    ys = sorted({p[1] for ring in rings for p in ring})
    filled = {rid: cells(ring, xs, ys) for rid, _, ring in rooms}

    violations, not_checked = [], []
    if rectilinear(site):
        site_cells = cells(site, xs, ys)
        for rid, _, _ in rooms:
            outside = area_of(filled[rid] - site_cells, xs, ys)
            if outside:
                violations.append({"code": "outside_site", "room": rid, "area_m2": m2(outside),
                                   "area_mm2": outside})
    else:
        not_checked.append("site containment: site is not rectilinear")
    for a, b in combinations(filled, 2):
        shared = area_of(filled[a] & filled[b], xs, ys)
        if shared:
            violations.append({"code": "overlap", "rooms": [a, b], "area_m2": m2(shared),
                               "area_mm2": shared})

    meta = (rules or {}).get("meta") or {}
    sourced = rules is not None and all(meta.get(k) for k in ("source", "date", "jurisdiction"))
    if not sourced:
        not_checked.append("size rules: no rules file with source, date and jurisdiction")
    report = []
    for rid, kind, ring in rooms:
        twice = twice_area(ring)
        width = None
        if len(ring) == 4:
            width = min(max(p[k] for p in ring) - min(p[k] for p in ring) for k in (0, 1))
        report.append({"id": rid, "type": kind, "area_m2": m2(Decimal(twice) / 2),
                       "clear_width_mm": width})
        if not sourced:
            continue
        rule = (rules.get("rooms") or {}).get(kind) or {}
        for key in ("min_area_m2", "min_clear_width_mm"):
            limit = rule.get(key)
            if limit is None:
                not_checked.append(f"{rid}: no {key} rule for type {kind}")
                continue
            if type(limit) not in (int, float) or not 0 < limit < 1e12:
                raise InputError(f"rules: {kind}.{key} must be a positive number")
            if key == "min_area_m2":
                if Decimal(twice) / 2 < Decimal(str(limit)) * 1_000_000:
                    violations.append({"code": "area_below_minimum", "room": rid, "limit": limit})
            elif width is None:
                not_checked.append(f"{rid}: clear width of a non-rectangular room")
            elif width < limit:
                violations.append({"code": "width_below_minimum", "room": rid, "limit": limit})
    status = "fail" if violations else "incomplete" if not_checked else "pass"
    return {"status": status, "site_area_m2": m2(Decimal(twice_area(site)) / 2), "rooms": report,
            "violations": violations, "not_checked": not_checked,
            "rules_source": meta if sourced else None,
            "scope": "geometry and listed size rules only; not a regulatory approval"}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("layout")
    parser.add_argument("--rules")
    args = parser.parse_args(argv)
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    try:
        with open(args.layout, encoding="utf-8") as handle:
            layout = json.load(handle)
        rules = None
        if args.rules:
            with open(args.rules, encoding="utf-8") as handle:
                rules = json.load(handle)
            if not isinstance(rules, dict):
                raise InputError("rules: must be a JSON object")
        result = check(layout, rules)
    except (OSError, ValueError, InputError, AttributeError, TypeError) as error:
        print(f"error: {error}", file=sys.stderr)
        return 2
    print(json.dumps(result, indent=2, ensure_ascii=False))
    return {"pass": 0, "fail": 1, "incomplete": 3}[result["status"]]


if __name__ == "__main__":
    sys.exit(main())
