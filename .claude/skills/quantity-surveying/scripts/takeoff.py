#!/usr/bin/env python3
"""Traceable quantity takeoff from a Smart Engineer model (schema v3 to v6). Standard library only."""
import argparse
import csv
import hashlib
import json
import sys
from decimal import Decimal, InvalidOperation, getcontext
from pathlib import Path

getcontext().prec = 40
LIMIT = 10_000_000
M = Decimal(1000)
FIELDS = ("item", "unit", "level", "thickness_mm", "height_mm", "approval", "net_quantity",
          "waste_factor", "priced_quantity", "unit_price", "amount", "formula", "sources")


class InputError(Exception):
    pass


def point(raw, name):
    if not isinstance(raw, dict) or not all(
            type(raw.get(k)) is int and abs(raw[k]) <= LIMIT for k in ("x", "y")):
        raise InputError(f"{name}: coordinates must be integer millimetres")
    return raw["x"], raw["y"]


def length(a, b):
    return Decimal((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2).sqrt()


def load_rates(raw):
    meta = raw.get("meta") or {}
    if not all(isinstance(meta.get(k), str) and meta[k].strip()
               for k in ("currency", "date", "source")):
        raise InputError("rates: meta.currency, meta.date and meta.source are required")
    rates = {}
    for key, entry in (raw.get("items") or {}).items():
        values = {}
        for field in ("unit_price", "waste_factor"):
            value = entry.get(field)
            if value is not None:
                if isinstance(value, bool):
                    raise InputError(f"rates: {key}.{field} must be a number")
                try:
                    value = Decimal(str(value))
                except InvalidOperation:
                    raise InputError(f"rates: {key}.{field} must be a number") from None
                if not value.is_finite() or value < 0 or (field == "waste_factor" and value > 1):
                    raise InputError(f"rates: {key}.{field} is out of range")
            values[field] = value
        rates[key] = values
    return meta, rates


def takeoff(model, rates_raw=None):
    if not isinstance(model, dict) or model.get("schemaVersion") not in (3, 4, 5, 6, 7) or model.get("units") != "mm":
        raise InputError('model: needs schemaVersion 3, 4, 5, 6 or 7 and units "mm"')
    meta, rates = load_rates(rates_raw) if rates_raw is not None else (None, {})
    levels = {lv["id"]: lv["name"] for lv in model["levels"]}
    warnings, groups, seen, wall_level = [], {}, set(), {}
    for wall in model["elements"]:
        wid = wall.get("id")
        if wall.get("type") != "wall" or not isinstance(wid, str) or wid in seen:
            raise InputError(f"element {wid!r}: unsupported type or duplicate id")
        seen.add(wid)
        if wall.get("levelId") not in levels:
            raise InputError(f"wall {wid}: unknown level")
        for key in ("thicknessMm", "heightMm"):
            if type(wall.get(key)) is not int or not 0 < wall[key] <= LIMIT:
                raise InputError(f"wall {wid}: {key} must be a positive integer")
        run = length(point(wall.get("start"), wid), point(wall.get("end"), wid))
        if run == 0:
            raise InputError(f"wall {wid}: zero length")
        key = (wall["levelId"], wall["thicknessMm"], wall["heightMm"], wall.get("approval"))
        groups.setdefault(key, []).append((wid, run))
        wall_level[wid] = wall["levelId"]

    rows = []

    def add(item, unit, quantity, formula, sources, **extra):
        rate = rates.get(item, {})
        waste, price = rate.get("waste_factor"), rate.get("unit_price")
        priced = quantity * (1 + waste) if waste is not None else None
        amount = priced * price if priced is not None and price is not None else None
        rows.append({**dict.fromkeys(FIELDS), "item": item, "unit": unit, "net_quantity": quantity,
                     "waste_factor": waste, "priced_quantity": priced, "unit_price": price,
                     "amount": amount, "formula": formula, "sources": sources, **extra})

    for (level, thick, height, approval), walls in sorted(groups.items(), key=str):
        total = sum((w[1] for w in walls), Decimal(0))
        ids = [w[0] for w in walls]
        info = dict(level=levels[level], thickness_mm=thick, height_mm=height, approval=approval)
        add("wall_length_m", "m", total / M, "sum(centreline length)", ids, **info)
        add("wall_face_area_m2", "m2", total * height / M**2, "length*height", ids, **info)
        add("wall_volume_m3", "m3", total * thick * height / M**3,
            "length*thickness*height", ids, **info)
    openings = {}  # (level, type) -> [(id, width, height)]; only schema v6 has them
    seen_openings = set()
    for o in model.get("openings", []):
        oid = o.get("id")
        if (o.get("type") not in ("door", "window") or not isinstance(oid, str) or oid in seen_openings
                or oid in seen):
            raise InputError(f"opening {oid!r}: unsupported type or duplicate id")
        seen_openings.add(oid)
        if o.get("wallId") not in wall_level:
            raise InputError(f"opening {oid}: unknown wall")
        for key in ("widthMm", "heightMm"):
            if type(o.get(key)) is not int or not 0 < o[key] <= LIMIT:
                raise InputError(f"opening {oid}: {key} must be a positive integer")
        openings.setdefault((wall_level[o["wallId"]], o["type"]), []).append((oid, o["widthMm"], o["heightMm"]))
    if groups:
        warnings.append("wall junction overlaps are not deducted"
                        + ("; openings are counted and measured separately, not deducted from wall quantities"
                           if openings else " and there are no openings in the model"))
        if any(key[3] != "approved" for key in groups):
            warnings.append("includes unapproved walls")
    else:
        warnings.append("model has no walls")

    for (level, kind), items in sorted(openings.items()):
        ids, info = [i[0] for i in items], dict(level=levels[level])
        add(f"{kind}_count", "no", Decimal(len(items)), "count", ids, **info)
        add(f"{kind}_area_m2", "m2", sum((Decimal(w * h) for _, w, h in items), Decimal(0)) / M**2,
            "sum(width*height)", ids, **info)

    boundary = model["site"]["boundary"]
    if boundary is None:
        warnings.append("site boundary is not defined")
    else:
        ring = [point(p, "site") for p in boundary]
        if len(ring) < 3:
            raise InputError("site: needs at least 3 points")
        pairs = list(zip(ring, ring[1:] + ring[:1]))
        area = Decimal(abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in pairs))) / 2
        add("site_area_m2", "m2", area / M**2, "shoelace area", ["site.boundary"])
        add("site_perimeter_m", "m", sum((length(a, b) for a, b in pairs), Decimal(0)) / M,
            "sum(edge length)", ["site.boundary"])
        warnings.append("site polygon validity (self-intersection) must be checked by the model checks")
    if model.get("drawings"):
        warnings.append(f"{len(model['drawings'])} drawing objects ignored: not building elements")
    if meta and any(r["amount"] is None for r in rows):
        warnings.append("some rows have no amount: price or waste factor missing")

    total = sum((r["amount"] for r in rows if r["amount"] is not None), Decimal(0))
    step = Decimal("0.001")
    for row in rows:
        for key in ("net_quantity", "priced_quantity", "amount"):
            if row[key] is not None:
                row[key] = str(row[key].quantize(step))
        for key in ("waste_factor", "unit_price"):
            if row[key] is not None:
                row[key] = str(row[key])
    priced = any(r["amount"] is not None for r in rows)
    return {"rows": rows, "warnings": warnings, "rates_meta": meta,
            "partial_total": str(total.quantize(step)) if priced else None,
            "status": "draft for review"}


def safe_cell(value):
    """Stop spreadsheet programs from running text taken from the model as a formula."""
    if isinstance(value, str) and value[:1] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + value
    return value


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model", type=Path)
    parser.add_argument("--rates", type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--csv", type=Path)
    args = parser.parse_args(argv)
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    inputs = {p.resolve() for p in (args.model, args.rates) if p}
    try:
        if any(p and p.resolve() in inputs for p in (args.out, args.csv)):
            raise InputError("output path must differ from the input files")
        data = args.model.read_bytes()
        rates = json.loads(args.rates.read_text("utf-8")) if args.rates else None
        result = takeoff(json.loads(data), rates)
        result["model_sha256"] = hashlib.sha256(data).hexdigest()
        text = json.dumps(result, indent=2, ensure_ascii=False)
        if args.out:
            args.out.write_text(text + "\n", "utf-8")
        else:
            print(text)
        if args.csv:
            # utf-8-sig so that spreadsheet programs show Persian level names correctly
            with args.csv.open("w", encoding="utf-8-sig", newline="") as handle:
                writer = csv.DictWriter(handle, FIELDS)
                writer.writeheader()
                for row in result["rows"]:
                    writer.writerow({k: safe_cell(";".join(v) if k == "sources" else v)
                                     for k, v in row.items()})
    except (OSError, ValueError, KeyError, TypeError, AttributeError, InputError) as error:
        print(f"error: {error!r}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
