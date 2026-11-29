"""Building model schema, version 1. Mirrors packages/building-model/src/model.ts."""
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

from .geometry import MAX_COORD_MM, GeometryError, is_valid_point, validate_polygon

SCHEMA_VERSION = 1
MAX_LEVELS = 200
MAX_ELEMENTS = 20_000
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


class BuildingModel(Strict):
    schemaVersion: Literal[1]
    units: Literal["mm"]
    site: Site
    levels: list[Level] = Field(max_length=MAX_LEVELS)
    elements: list[Wall] = Field(max_length=MAX_ELEMENTS)


def empty_model() -> dict:
    return {
        "schemaVersion": SCHEMA_VERSION,
        "units": "mm",
        "site": {"boundary": None, "northAngleDeg": None},
        "levels": [],
        "elements": [],
    }


def check_model(m: BuildingModel) -> list[str]:
    errors: list[str] = []
    ids = [lv.id for lv in m.levels] + [e.id for e in m.elements]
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
    return errors
