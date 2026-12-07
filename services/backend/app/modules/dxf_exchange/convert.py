"""Conversion between the building model and neutral DXF primitives. No DXF library here.

A primitive is a dict with "type", "layer" and geometry in DXF units. Import never guesses units
and reports everything it drops or approximates.
"""
import math
import re
import uuid
from collections import Counter

from app.modules.building_model.geometry import MAX_COORD_MM
from app.modules.dxf_exchange.walls import opening_symbol, wall_polylines
from app.modules.building_model.schema import (
    MAX_AXES, MAX_AXIS_LABEL, MAX_DRAWINGS, MAX_LAYERS, MAX_POLYLINE_POINTS, MAX_TEXT_LENGTH,
    BuildingModel, check_model,
)

UNIT_MM = {"mm": 1.0, "cm": 10.0, "dm": 100.0, "m": 1000.0, "in": 25.4, "ft": 304.8}
DIMENSION_TEXT_MM = 200
INSUNITS = {1: "in", 2: "ft", 4: "mm", 5: "cm", 6: "m", 14: "dm"}
SITE_LAYER = "SE-SITE"
WALL_LAYER = "SE-WALLS"
OPENING_LAYER = "SE-OPENINGS"
AXES_LAYER = "SE-AXES"
AXIS_LABEL_MM = 250
AXIS_LABEL_GAP_MM = 400  # the label sits this far beyond the start of the axis
AXIS_MATCH_MM = 1.0  # how far from that place a text may be and still be the label of the axis
BAD_NAME = re.compile(r'[<>/\\":;?*|=,`\x00-\x1f]')
MAX_DXF_NAME = 255
SPLINE_TOLERANCE = 0.01  # mm, for recognising curves written by this application


class DxfError(ValueError):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def declared_insunits(data: bytes) -> int | None:
    """$INSUNITS as written in the file; library defaults must not decide the scale."""
    match = re.search(rb"\$INSUNITS[ \t]*\r?\n[ \t]*70[ \t]*\r?\n[ \t]*(\d{1,3})", data)
    return int(match.group(1)) if match else None


def beziers(points: list, closed: bool) -> list:
    """Cubic segments of the model curve; same formula as curveBeziers in cad-engine."""
    n = len(points)

    def at(i):
        return points[i % n] if closed else points[max(0, min(n - 1, i))]

    out = []
    for i in range(n if closed else n - 1):
        p0, p1, p2, p3 = at(i - 1), at(i), at(i + 1), at(i + 2)
        c1 = (p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6)
        c2 = (p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6)
        out.append((p1, c1, c2, p2))
    return out


def curve_spline(points: list, closed: bool) -> tuple[list, list]:
    """Exact B-spline form of a model curve: control points and knots."""
    segments = beziers(points, closed)
    controls = [segments[0][0]]
    for segment in segments:
        controls.extend(segment[1:])
    count = len(segments)
    knots = [0] * 4 + [k for k in range(1, count) for _ in range(3)] + [count] * 4
    return controls, knots


def recognise_curve(primitive: dict, factor: float):
    """(points, closed) when a spline is exactly a model curve, otherwise None."""
    controls = [(p[0] * factor, p[1] * factor) for p in primitive.get("controls", [])]
    knots = primitive.get("knots", [])
    count, rest = divmod(len(controls) - 1, 3)
    if primitive.get("degree") != 3 or primitive.get("rational") or rest or not 1 <= count:
        return None
    expected = [0] * 4 + [k for k in range(1, count) for _ in range(3)] + [count] * 4
    if len(knots) != len(expected) or any(abs(a - b) > 1e-9 for a, b in zip(knots, expected)):
        return None
    through = controls[::3]
    candidates = [(through, False)]
    if count >= 3 and math.dist(through[0], through[-1]) <= SPLINE_TOLERANCE:
        candidates.insert(0, (through[:-1], True))
    for points, closed in candidates:
        rebuilt, _ = curve_spline(points, closed)
        if len(rebuilt) == len(controls) and all(
                math.dist(a, b) <= SPLINE_TOLERANCE for a, b in zip(rebuilt, controls)):
            return points, closed
    return None


# ---------------------------------------------------------------- export

def _layer_names(model: BuildingModel) -> dict:
    """DXF names are unique without regard to case and exclude some characters."""
    used = {"0", "defpoints", SITE_LAYER.lower(), WALL_LAYER.lower(), OPENING_LAYER.lower(),
            AXES_LAYER.lower()}
    names = {}
    for layer in model.layers:
        base = BAD_NAME.sub("_", layer.name).strip()[:MAX_DXF_NAME - 10] or "layer"
        name, number = base, 2
        while name.lower() in used:
            name, number = f"{base}_{number}", number + 1
        used.add(name.lower())
        names[layer.id] = name
    return names


def _xy(p) -> tuple[int, int]:
    return p.x, p.y


def _half_up(v: float) -> int:
    return math.floor(v + 0.5)  # same rounding as Math.round in the TypeScript engine


def dimension_parts(d) -> list:
    """An aligned dimension as plain geometry: two extension lines, the dimension line and its
    label (the value is computed from the points). Mirrors dimensionLine in the TypeScript engine."""
    length = math.hypot(d.end.x - d.start.x, d.end.y - d.start.y)
    ux, uy = (d.end.x - d.start.x) / length, (d.end.y - d.start.y) / length
    shift = lambda q: (_half_up(q.x - uy * d.offsetMm), _half_up(q.y + ux * d.offsetMm))  # noqa: E731
    a, b = shift(d.start), shift(d.end)
    angle = math.degrees(math.atan2(uy, ux))
    if angle > 90 or angle < -90:
        angle += 180  # keep the figure upright
    return [
        {"type": "line", "points": [_xy(d.start), a]},
        {"type": "line", "points": [_xy(d.end), b]},
        {"type": "line", "points": [a, b]},
        {"type": "text", "position": ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), "center": True,
         "text": f"{length / 1000:.3f}", "height": DIMENSION_TEXT_MM, "rotation": angle % 360},
    ]


def model_to_primitives(model: BuildingModel) -> tuple[list, list]:
    """(layers, primitives) in millimetres."""
    names = _layer_names(model)
    layers = [{"name": names[x.id], "color": x.color, "visible": x.visible, "locked": x.locked}
              for x in model.layers]
    out = []
    for d in model.drawings:
        item = {"layer": names[d.layerId]}
        if d.type == "dimension":
            out += [{"layer": item["layer"], **part} for part in dimension_parts(d)]
            continue
        if d.type == "text":
            item.update(type="text", position=_xy(d.position), text=d.text, height=d.heightMm,
                        rotation=d.rotationDeg, center=False)
        elif d.type == "line":
            item.update(type="line", points=[_xy(d.start), _xy(d.end)])
        elif d.type == "polyline":
            item.update(type="polyline", points=[_xy(p) for p in d.points], closed=d.closed)
        elif d.type == "curve":
            controls, knots = curve_spline([_xy(p) for p in d.points], d.closed)
            item.update(type="spline", degree=3, controls=controls, knots=knots)
        else:
            item.update(type=d.type, center=_xy(d.center), radius=d.radiusMm)
            if d.type == "arc":
                item.update(start=d.startDeg, end=d.endDeg)
        out.append(item)
    if model.site.boundary:
        layers.append({"name": SITE_LAYER, "color": "#00ff00", "visible": True, "locked": False})
        out.append({"type": "polyline", "layer": SITE_LAYER, "closed": True,
                    "points": [_xy(p) for p in model.site.boundary]})
    if model.axes:
        layers.append({"name": AXES_LAYER, "color": "#ffaa00", "visible": True, "locked": False})
        for a in model.axes:
            length = math.hypot(a.end.x - a.start.x, a.end.y - a.start.y)
            ux, uy = (a.end.x - a.start.x) / length, (a.end.y - a.start.y) / length
            out.append({"type": "line", "layer": AXES_LAYER, "points": [_xy(a.start), _xy(a.end)]})
            out.append({"type": "text", "layer": AXES_LAYER, "center": True, "text": a.label,
                        "height": AXIS_LABEL_MM, "rotation": 0,
                        "position": (a.start.x - ux * AXIS_LABEL_GAP_MM,
                                     a.start.y - uy * AXIS_LABEL_GAP_MM)})
    if model.elements:
        layers.append({"name": WALL_LAYER, "color": "#ffbf00", "visible": True, "locked": False})
        out += [{"type": "polyline", "layer": WALL_LAYER, "closed": closed, "points": points}
                for points, closed in wall_polylines(model.elements, model.openings)]
    walls = {w.id: w for w in model.elements}
    symbols = [(o, opening_symbol(walls[o.wallId], o)) for o in model.openings
               if o.wallId in walls and not (walls[o.wallId].start == walls[o.wallId].end)]
    if symbols:
        layers.append({"name": OPENING_LAYER, "color": "#00bfff", "visible": True, "locked": False})
        def r3(p):  # coordinates to 0.001 mm, like the wall outlines
            return (round(p[0], 3) + 0.0, round(p[1], 3) + 0.0)

        for _, (segments, arcs) in symbols:
            out += [{"type": "line", "layer": OPENING_LAYER, "points": [r3(a), r3(b)]} for a, b in segments]
            out += [{"type": "arc", "layer": OPENING_LAYER, "center": r3(c), "radius": r,
                     "start": round(start, 6) + 0.0, "end": round((start + sweep) % 360, 6) + 0.0}
                    for c, r, start, sweep in arcs]
    return layers, out


# ---------------------------------------------------------------- import

class _Importer:
    def __init__(self, factor: float):
        self.factor = factor
        self.drawings: list[tuple[str, dict]] = []
        self.skipped: Counter = Counter()
        self.notes: Counter = Counter()

    def point(self, raw, mirrored=False) -> dict:
        x, y = raw[0] * self.factor, raw[1] * self.factor
        if mirrored:
            x = -x
        if not (math.isfinite(x) and math.isfinite(y)
                and abs(x) <= MAX_COORD_MM and abs(y) <= MAX_COORD_MM):
            raise DxfError("coordinate_out_of_range")
        point = {"x": math.floor(x + 0.5), "y": math.floor(y + 0.5)}
        if abs(point["x"] - x) > 1e-6 or abs(point["y"] - y) > 1e-6:
            self.notes["coordinates_rounded_to_mm"] += 1
        return point

    def add(self, layer: str, drawing: dict):
        if len(self.drawings) >= MAX_DRAWINGS:
            raise DxfError("too_many_drawings")
        self.drawings.append((layer, drawing))

    def path(self, layer: str, points: list, closed: bool, kind="polyline"):
        clean = []
        for p in points:
            if not clean or clean[-1] != p:
                clean.append(p)
        # an open path may end where it starts; only a closed one repeats the point needlessly
        if closed and len(clean) > 1 and clean[0] == clean[-1]:
            clean.pop()
        if len(clean) < 2:
            raise DxfError("degenerate")
        closed = closed and len(clean) >= 3
        if len(clean) <= MAX_POLYLINE_POINTS:
            self.add(layer, {"type": kind, "points": clean, "closed": closed})
            return
        self.notes["long_paths_split"] += 1
        if closed:
            clean.append(clean[0])
        step = MAX_POLYLINE_POINTS - 1
        for i in range(0, len(clean) - 1, step):
            self.add(layer, {"type": "polyline", "points": clean[i:i + step + 1], "closed": False})

    def round_shape(self, layer: str, center: dict, radius: float, angles=None):
        size = math.floor(radius + 0.5) if math.isfinite(radius) else 0
        if size <= 0:
            raise DxfError("degenerate")
        if size > MAX_COORD_MM:
            raise DxfError("coordinate_out_of_range")
        if abs(size - radius) > 1e-6:
            self.notes["coordinates_rounded_to_mm"] += 1
        if angles is None:
            self.add(layer, {"type": "circle", "center": center, "radiusMm": size})
            return
        start, end = (round(a % 360, 6) % 360 for a in angles)
        if start == end:
            # a DXF arc with equal angles is a full circle
            self.add(layer, {"type": "circle", "center": center, "radiusMm": size})
            return
        self.add(layer, {"type": "arc", "center": center, "radiusMm": size,
                         "startDeg": start, "endDeg": end})

    def bulged(self, layer: str, vertices: list, closed: bool, mirrored: bool):
        """A polyline with arc segments becomes separate lines and arcs."""
        self.notes["polylines_with_arcs_split"] += 1
        pairs = list(zip(vertices, vertices[1:]))
        if closed and len(vertices) > 1:
            pairs.append((vertices[-1], vertices[0]))
        sign = -1 if mirrored else 1
        for first, second in pairs:
            a = (sign * first[0] * self.factor, first[1] * self.factor)
            b = (sign * second[0] * self.factor, second[1] * self.factor)
            bulge = sign * first[2]
            chord = math.dist(a, b)
            if chord == 0:
                continue
            if abs(bulge) > 1e-9:
                offset = chord * (1 - bulge * bulge) / (4 * bulge)
                center = ((a[0] + b[0]) / 2 - (b[1] - a[1]) / chord * offset,
                          (a[1] + b[1]) / 2 + (b[0] - a[0]) / chord * offset)
                radius = math.dist(center, a)
                if radius <= MAX_COORD_MM:
                    angle_a, angle_b = (math.degrees(math.atan2(p[1] - center[1],
                                                                p[0] - center[0])) for p in (a, b))
                    angles = (angle_a, angle_b) if bulge > 0 else (angle_b, angle_a)
                    middle = self.point((center[0] / self.factor, center[1] / self.factor))
                    self.round_shape(layer, middle, radius, angles)
                    continue
                self.notes["very_large_radius_as_line"] += 1
            start = self.point(first, mirrored)
            end = self.point(second, mirrored)
            if start != end:
                self.add(layer, {"type": "line", "start": start, "end": end})

    def text(self, layer: str, item: dict, mirrored: bool):
        """TEXT and MTEXT as one line of text anchored at its lower-left corner (a drawing is never guessed at)."""
        if mirrored:
            raise DxfError("mirrored_text")
        height = item["height"] * self.factor
        if not (math.isfinite(height) and height > 0):
            raise DxfError("degenerate")
        if height > MAX_COORD_MM:
            raise DxfError("coordinate_out_of_range")
        text = " ".join(item["text"].replace("\x00", "").split())
        if not text:
            raise DxfError("degenerate")
        if len(text) > MAX_TEXT_LENGTH:
            text = text[:MAX_TEXT_LENGTH]
            self.notes["text_truncated"] += 1
        rotation = item["rotation"]
        if not math.isfinite(rotation):
            raise DxfError("degenerate")
        if item.get("approximate") or item.get("center"):
            self.notes["text_anchor_approximate"] += 1
        self.add(layer, {"type": "text", "position": self.point(item["position"]), "text": text,
                         "heightMm": max(1, math.floor(height + 0.5)),
                         "rotationDeg": round(rotation % 360, 6) % 360})

    def dimension(self, layer: str, item: dict, mirrored: bool):
        """A linear or aligned dimension. The model measures the distance between its two points, so a
        linear dimension is read only when it is parallel to them; the offset is how far the dimension
        line is to the left of start -> end."""
        if mirrored:
            raise DxfError("mirrored_dimension")
        first, second = item["points"]
        start, end = self.point(first), self.point(second)
        if start == end:
            raise DxfError("degenerate")
        dx, dy = (second[0] - first[0]) * self.factor, (second[1] - first[1]) * self.factor
        length = math.hypot(dx, dy)
        if item.get("rotated"):
            turn = (math.degrees(math.atan2(dy, dx)) - item["angle"]) % 180
            if min(turn, 180 - turn) > 0.01:
                raise DxfError("dimension_not_aligned")
        through = item["through"]
        offset = ((through[0] - first[0]) * self.factor * -dy + (through[1] - first[1]) * self.factor * dx) / length
        if not (math.isfinite(offset) and abs(offset) <= MAX_COORD_MM):
            raise DxfError("coordinate_out_of_range")
        self.add(layer, {"type": "dimension", "start": start, "end": end, "offsetMm": math.floor(offset + 0.5)})

    def restore_axes(self, primitives: list, taken: set, room: int, new_id) -> tuple[list, list]:
        """Axes this program wrote: on the axes layer a line with its label (a text centred at the
        place the export puts it). Nothing else is taken for an axis: DXF has no such thing. What does
        not fit stays among the primitives and is imported as an ordinary line or text."""
        name = AXES_LAYER.lower()
        lines = [i for i, p in enumerate(primitives) if p["layer"].lower() == name and p["type"] == "line"]
        texts = [i for i, p in enumerate(primitives) if p["layer"].lower() == name and p["type"] == "text"]
        used, axes = set(), []
        for i in lines:
            if len(axes) >= room:
                break
            a, b = primitives[i]["points"]
            length = math.hypot((b[0] - a[0]) * self.factor, (b[1] - a[1]) * self.factor)
            if length == 0:
                continue
            ux, uy = (b[0] - a[0]) * self.factor / length, (b[1] - a[1]) * self.factor / length
            wanted = (a[0] * self.factor - ux * AXIS_LABEL_GAP_MM, a[1] * self.factor - uy * AXIS_LABEL_GAP_MM)
            near = [(math.dist((primitives[t]["position"][0] * self.factor, primitives[t]["position"][1] * self.factor),
                               wanted), t) for t in texts if t not in used]
            near = [n for n in near if n[0] <= AXIS_MATCH_MM]
            if not near:
                continue
            _, t = min(near)
            label = primitives[t]["text"].replace("\x00", "").strip()
            key = label.lower()
            try:
                start, end = self.point(a), self.point(b)
            except DxfError:
                continue
            if not label or len(label) > MAX_AXIS_LABEL or key in taken or start == end:
                continue
            taken.add(key)
            used.update((i, t))
            axes.append({"id": new_id(), "label": label, "start": start, "end": end})
        return [p for i, p in enumerate(primitives) if i not in used], axes

    def convert(self, item: dict):
        kind, layer = item["type"], item["layer"]
        normal = item.get("extrusion", (0.0, 0.0, 1.0))
        if abs(normal[0]) > 1e-9 or abs(normal[1]) > 1e-9:
            raise DxfError("tilted_plane")
        # only entities stored in their own plane are mirrored by a downward normal
        mirrored = normal[2] < 0 and kind in ("lwpolyline", "circle", "arc")
        if item.get("has_z"):
            self.notes["3d_geometry_flattened"] += 1
        if kind == "line":
            start, end = (self.point(p) for p in item["points"])
            if start == end:
                raise DxfError("degenerate")
            self.add(layer, {"type": "line", "start": start, "end": end})
        elif kind in ("lwpolyline", "polyline"):
            vertices = item["points"]
            if any(len(v) > 2 and v[2] for v in vertices):
                self.bulged(layer, vertices, item["closed"], mirrored)
            else:
                self.path(layer, [self.point(v, mirrored) for v in vertices], item["closed"])
        elif kind in ("circle", "arc"):
            angles = None
            if kind == "arc":
                angles = (item["start"], item["end"])
                if mirrored:
                    angles = (180 - item["end"], 180 - item["start"])
            self.round_shape(layer, self.point(item["center"], mirrored),
                             item["radius"] * self.factor, angles)
        elif kind == "spline":
            curve = recognise_curve(item, self.factor)
            if curve:
                points = [self.point((x / self.factor, y / self.factor)) for x, y in curve[0]]
                self.path(layer, points, curve[1], "curve")
            else:
                if not item.get("flattened"):
                    raise DxfError("unreadable_spline")
                self.notes["curves_approximated"] += 1
                self.path(layer, [self.point(p) for p in item["flattened"]], False)
        elif kind == "dimension":
            self.dimension(layer, item, mirrored=normal[2] < 0)
        elif kind == "text":
            self.text(layer, item, mirrored=normal[2] < 0)
        elif kind == "path":
            self.notes["curves_approximated"] += 1
            self.path(layer, [self.point(p) for p in item["points"]], False)
        else:
            raise DxfError("unsupported")


def resolve_units(insunits: int | None, override: str | None) -> tuple[str, str]:
    if override is not None:
        if override not in UNIT_MM:
            raise DxfError("unknown_units")
        return override, "user"
    if insunits not in INSUNITS:
        raise DxfError("units_required")
    return INSUNITS[insunits], "file"


def import_primitives(model: BuildingModel, layers: list, primitives: list, unit: str,
                      new_id=lambda: f"dxf-{uuid.uuid4().hex}", level_id: str | None = None
                      ) -> tuple[BuildingModel, dict]:
    """A new model with the imported drawings (and the axes this program wrote) added; the given model is
    not changed. With a level, the drawings are put on it; it must exist, be shown and not be locked."""
    if level_id is not None:
        level = next((x for x in model.levels if x.id == level_id), None)
        if level is None:
            raise DxfError("unknown_level")
        if level.hidden:
            raise DxfError("level_hidden")
        if level.locked:
            raise DxfError("level_locked")
    importer = _Importer(UNIT_MM[unit])
    primitives, axes = importer.restore_axes(
        primitives, {a.label.strip().lower() for a in model.axes}, MAX_AXES - len(model.axes), new_id)
    for item in primitives:
        if item["type"] == "unsupported":
            importer.skipped[item["name"]] += 1
            continue
        before, notes = len(importer.drawings), importer.notes.copy()
        try:
            importer.convert(item)
        except DxfError as error:
            if error.code == "too_many_drawings":
                raise
            del importer.drawings[before:]
            importer.notes = notes
            importer.skipped[f"{item['type'].upper()}:{error.code}"] += 1
    if not importer.drawings and not axes:
        raise DxfError("nothing_to_import")

    data = model.model_dump(mode="json")
    source = {x["name"].lower(): x for x in layers}
    existing = {x["name"].lower(): x for x in data["layers"]}
    taken = set(existing)
    targets, added = {}, []
    for layer_name, drawing in importer.drawings:
        key = layer_name.lower()
        if key not in targets:
            match = existing.get(key)
            if match and not match["locked"]:
                targets[key] = match["id"]
            else:
                info = source.get(key, {})
                base = layer_name.replace("\x00", "")[:190] or "DXF"
                name, number = base, 2
                while name.lower() in taken:
                    name, number = f"{base} ({number})", number + 1
                taken.add(name.lower())
                layer = {"id": new_id(), "name": name,
                         "color": info.get("color", "#e6e9ec"),
                         "visible": info.get("visible", True),
                         "locked": info.get("locked", False)}
                data["layers"].append(layer)
                added.append(name)
                targets[key] = layer["id"]
        data["drawings"].append({"id": new_id(), "layerId": targets[key], "levelId": level_id,
                                 "locked": False, **drawing})
    data["axes"] += axes
    if len(data["layers"]) > MAX_LAYERS:
        raise DxfError("too_many_layers")
    if len(data["drawings"]) > MAX_DRAWINGS:
        raise DxfError("too_many_drawings")
    merged = BuildingModel.model_validate(data)
    if check_model(merged):
        raise DxfError("invalid_result")

    xs, ys = [], []
    for a in axes:
        xs += [a["start"]["x"], a["end"]["x"]]
        ys += [a["start"]["y"], a["end"]["y"]]
    for _, d in importer.drawings:
        if d["type"] == "text":
            xs.append(d["position"]["x"])
            ys.append(d["position"]["y"])
        elif "center" in d:
            r = d["radiusMm"]
            xs += [d["center"]["x"] - r, d["center"]["x"] + r]
            ys += [d["center"]["y"] - r, d["center"]["y"] + r]
        else:
            for p in d.get("points") or [d["start"], d["end"]]:
                xs.append(p["x"])
                ys.append(p["y"])
    report = {"imported": len(importer.drawings), "axes_added": len(axes), "skipped": dict(importer.skipped),
              "notes": dict(importer.notes), "layers_added": added,
              "bounds_mm": [min(xs), min(ys), max(xs), max(ys)]}
    return merged, report
