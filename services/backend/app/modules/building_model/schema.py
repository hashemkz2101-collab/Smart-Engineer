"""Building model schema, version 6. Mirrors packages/building-model/src/model.ts."""
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

from .geometry import MAX_COORD_MM, GeometryError, is_valid_point, validate_polygon

SCHEMA_VERSION = 7
MAX_AXES = 500
MAX_AXIS_LABEL = 20
MAX_TEXT_LENGTH = 500
DEFAULT_LAYER_ID = "layer-0"
MAX_LAYERS = 200
MAX_DRAWINGS = 20_000
MAX_POLYLINE_POINTS = 5000
MAX_LEVELS = 200
MAX_ELEMENTS = 20_000
MAX_OPENINGS = 50_000
MAX_VERTICES_INPUT = 1000

NO_NUL = r"^[^\x00]*$"
Id = Annotated[str, Field(min_length=1, max_length=64, pattern=NO_NUL)]


class Strict(BaseModel):
    # unknown fields are rejected so that data is never silently dropped
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)


class Point(Strict):
    x: int
    y: int


class Site(Strict):
    boundary: list[Point] | None = Field(max_length=MAX_VERTICES_INPUT)
    northAngleDeg: float | None = Field(ge=-360, le=360)


class Level(Strict):
    id: Id
    name: str = Field(max_length=200, pattern=NO_NUL)
    elevationMm: int
    hidden: bool  # the level view is saved with the project; it says nothing about the building
    locked: bool


class Wall(Strict):
    id: Id
    type: Literal["wall"]
    levelId: Id
    locked: bool
    approval: Literal["unapproved", "approved"]
    start: Point
    end: Point
    thicknessMm: int = Field(gt=0, le=MAX_COORD_MM)
    heightMm: int = Field(gt=0, le=MAX_COORD_MM)


class Opening(Strict):
    """Version 6. A door or window in a wall. offsetMm is where it starts along the wall (from the wall's
    start point). For a door, hinge is the end of the opening the leaf is hinged at and swing the side of
    the wall (looking from start to end) the leaf opens to; a window ignores both."""
    id: Id
    type: Literal["door", "window"]
    wallId: Id
    locked: bool
    offsetMm: int = Field(ge=0, le=MAX_COORD_MM)
    widthMm: int = Field(gt=0, le=MAX_COORD_MM)
    heightMm: int = Field(gt=0, le=MAX_COORD_MM)
    sillMm: int = Field(ge=0, le=MAX_COORD_MM)
    hinge: Literal["start", "end"]
    swing: Literal["left", "right"]


class Layer(Strict):
    id: Id
    name: str = Field(max_length=200, pattern=NO_NUL)
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    visible: bool
    locked: bool


class DrawingBase(Strict):
    id: Id
    layerId: Id
    levelId: Id | None
    locked: bool


class LineDrawing(DrawingBase):
    type: Literal["line"]
    start: Point
    end: Point


class PolylineDrawing(DrawingBase):
    type: Literal["polyline"]
    points: list[Point] = Field(max_length=MAX_POLYLINE_POINTS)
    closed: bool


class CircleDrawing(DrawingBase):
    type: Literal["circle"]
    center: Point
    radiusMm: int


class ArcDrawing(DrawingBase):
    """Counter-clockwise from startDeg to endDeg."""
    type: Literal["arc"]
    center: Point
    radiusMm: int
    startDeg: float = Field(ge=0, lt=360)
    endDeg: float = Field(ge=0, lt=360)


class CurveDrawing(DrawingBase):
    type: Literal["curve"]
    points: list[Point] = Field(max_length=MAX_POLYLINE_POINTS)
    closed: bool


class TextDrawing(DrawingBase):
    """Version 4. Anchored at the lower-left corner; rotation counter-clockwise."""
    type: Literal["text"]
    position: Point
    text: str = Field(min_length=1, max_length=MAX_TEXT_LENGTH, pattern=NO_NUL)
    heightMm: int
    rotationDeg: float = Field(ge=0, lt=360)


class DimensionDrawing(DrawingBase):
    """Version 4. Aligned dimension start -> end; offsetMm positive to the left of that direction.
    The value is computed from the points, never stored."""
    type: Literal["dimension"]
    start: Point
    end: Point
    offsetMm: int


Drawing = Annotated[
    LineDrawing | PolylineDrawing | CircleDrawing | ArcDrawing | CurveDrawing
    | TextDrawing | DimensionDrawing,
    Field(discriminator="type"),
]


class Axis(Strict):
    """Version 5. A structural grid line; labels are unique (compared without case and spaces)."""
    id: Id
    label: str = Field(max_length=200, pattern=NO_NUL)  # the 20 character limit is a semantic check
    start: Point
    end: Point


class BuildingModel(Strict):
    schemaVersion: Literal[7]
    units: Literal["mm"]
    site: Site
    levels: list[Level] = Field(max_length=MAX_LEVELS)
    elements: list[Wall] = Field(max_length=MAX_ELEMENTS)
    layers: list[Layer] = Field(max_length=MAX_LAYERS)
    drawings: list[Drawing] = Field(max_length=MAX_DRAWINGS)
    axes: list[Axis] = Field(max_length=MAX_AXES)
    openings: list[Opening] = Field(max_length=MAX_OPENINGS)


def empty_model() -> dict:
    return {
        "schemaVersion": SCHEMA_VERSION,
        "units": "mm",
        "site": {"boundary": None, "northAngleDeg": None},
        "levels": [],
        "elements": [],
        "layers": [default_layer()],
        "drawings": [],
        "axes": [],
        "openings": [],
    }


def default_layer() -> dict:
    return {"id": DEFAULT_LAYER_ID, "name": "لایه پایه", "color": "#e6e9ec",
            "visible": True, "locked": False}


def upgrade_model(raw: dict) -> dict:
    """Bring a stored model to the current version without dropping data or editing history."""
    version = raw.get("schemaVersion")
    if version == SCHEMA_VERSION:
        return raw
    if not isinstance(version, int) or isinstance(version, bool) or not 1 <= version <= 6:
        raise ValueError("unsupported_schema_version")
    # one step at a time: 2 added layers and drawings, 3 and 4 only drawing types, 5 the axes,
    # 6 the openings, 7 the level view
    out = dict(raw)
    if version == 1:
        out.update(layers=[default_layer()], drawings=[])
    if version <= 4:
        out["axes"] = []
    if version <= 5:
        out["openings"] = []
    out["schemaVersion"] = SCHEMA_VERSION
    if isinstance(out.get("levels"), list):
        out["levels"] = [{**lv, "hidden": False, "locked": False} if isinstance(lv, dict) else lv
                         for lv in out["levels"]]
    return out


def _drawing_error(d) -> str | None:
    if d.type in ("line", "dimension"):
        points = [d.start, d.end]
    elif d.type in ("polyline", "curve"):
        points = d.points
    elif d.type == "text":
        points = [d.position]
    else:
        points = [d.center]
    if not all(is_valid_point((p.x, p.y)) for p in points):
        return "invalid_drawing_coordinate"
    if d.type == "text":
        if d.heightMm <= 0 or not d.text.strip():
            return "degenerate_drawing"
        return "invalid_drawing_coordinate" if d.heightMm > MAX_COORD_MM else None
    if d.type == "dimension":
        if abs(d.offsetMm) > MAX_COORD_MM:
            return "invalid_drawing_coordinate"
        return "degenerate_drawing" if d.start == d.end else None
    if d.type in ("circle", "arc"):
        if d.radiusMm <= 0:
            return "degenerate_drawing"
        if d.radiusMm > MAX_COORD_MM:
            return "invalid_drawing_coordinate"
        return "degenerate_drawing" if d.type == "arc" and d.startDeg == d.endDeg else None
    closed = d.type != "line" and d.closed
    if len(points) < (3 if closed else 2):
        return "degenerate_drawing"
    if any(a == b for a, b in zip(points, points[1:])):
        return "degenerate_drawing"
    if closed and points[0] == points[-1]:
        return "degenerate_drawing"
    return None


def check_model(m: BuildingModel) -> list[str]:
    errors: list[str] = []
    if not m.layers:
        errors.append("no_layers")
    ids = [i.id for group in (m.levels, m.elements, m.layers, m.drawings, m.axes, m.openings) for i in group]
    if len(set(ids)) != len(ids):
        errors.append("duplicate_id")
    if m.site.boundary is not None:
        try:
            validate_polygon([(p.x, p.y) for p in m.site.boundary])
        except GeometryError as exc:
            errors.append(f"site_{exc.code}")
    level_ids = {lv.id for lv in m.levels}
    if any(abs(lv.elevationMm) > MAX_COORD_MM for lv in m.levels):
        errors.append("invalid_elevation")
    if any(e.levelId not in level_ids for e in m.elements):
        errors.append("unknown_level")
    if any(
        not is_valid_point((p.x, p.y)) for e in m.elements for p in (e.start, e.end)
    ):
        errors.append("invalid_coordinate")
    if any(e.start == e.end for e in m.elements):
        errors.append("zero_length_wall")
    layer_ids = {layer.id for layer in m.layers}
    if any(d.layerId not in layer_ids for d in m.drawings):
        errors.append("unknown_layer")
    if any(d.levelId is not None and d.levelId not in level_ids for d in m.drawings):
        errors.append("unknown_drawing_level")
    found = {_drawing_error(d) for d in m.drawings}
    errors += [c for c in ("invalid_drawing_coordinate", "degenerate_drawing") if c in found]
    if any(not a.label.strip() or len(a.label) > MAX_AXIS_LABEL or not is_valid_point((a.start.x, a.start.y))
           or not is_valid_point((a.end.x, a.end.y)) or a.start == a.end for a in m.axes):
        errors.append("invalid_axis")
    labels = [a.label.strip().lower() for a in m.axes]
    if len(set(labels)) != len(labels):
        errors.append("duplicate_axis_label")
    walls = {w.id: w for w in m.elements}
    if any(o.wallId not in walls for o in m.openings):
        errors.append("unknown_wall")
    if any(_opening_error(o, walls.get(o.wallId)) for o in m.openings):
        errors.append("invalid_opening")
    if _overlapping_openings(m.openings):
        errors.append("overlapping_openings")
    return errors


def _opening_error(o, wall) -> bool:
    """True when the opening is taller than its wall or reaches beyond the wall's length (exact, in mm)."""
    if wall is None:
        return False  # reported as unknown_wall
    if o.sillMm + o.heightMm > wall.heightMm:
        return True
    dx, dy = wall.end.x - wall.start.x, wall.end.y - wall.start.y
    return (o.offsetMm + o.widthMm) ** 2 > dx * dx + dy * dy


def _overlapping_openings(openings) -> bool:
    by_wall: dict = {}
    for o in openings:
        by_wall.setdefault(o.wallId, []).append(o)
    for group in by_wall.values():
        group.sort(key=lambda o: o.offsetMm)
        if any(a.offsetMm + a.widthMm > b.offsetMm for a, b in zip(group, group[1:])):
            return True
    return False
