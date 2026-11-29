import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.modules.building_model.geometry import (
    GeometryError, polygon_perimeter_mm, polygon_twice_area_mm2,
)
from app.modules.building_model.schema import (
    BuildingModel, check_model, empty_model, upgrade_model,
)

GOLDEN = json.loads(
    (Path(__file__).parents[3] / "tests/golden/building_model.json").read_text("utf-8")
)


def pts(case):
    return [(p["x"], p["y"]) for p in case["points"]]


@pytest.mark.parametrize("case", GOLDEN["polygons"], ids=lambda c: c["name"])
def test_polygon(case):
    assert str(polygon_twice_area_mm2(pts(case))) == case["twiceAreaMm2"]
    assert polygon_perimeter_mm(pts(case)) == pytest.approx(case["perimeterMm"], abs=1e-6)


@pytest.mark.parametrize("case", GOLDEN["invalidPolygons"], ids=lambda c: c["name"])
def test_invalid_polygon(case):
    with pytest.raises(GeometryError) as info:
        polygon_twice_area_mm2(pts(case))
    assert info.value.code == case["error"]


@pytest.mark.parametrize("case", GOLDEN["models"], ids=lambda c: c["name"])
def test_model(case):
    assert check_model(BuildingModel.model_validate(case["model"])) == case["errors"]


def test_empty_model_does_not_invent_site_data():
    assert empty_model() == GOLDEN["models"][0]["model"]


def test_unknown_fields_and_versions_are_rejected():
    for bad in ({**empty_model(), "extra": 1}, {**empty_model(), "schemaVersion": 1}):
        with pytest.raises(ValidationError):
            BuildingModel.model_validate(bad)


def test_huge_integer_is_rejected_not_crashing():
    with pytest.raises(GeometryError) as info:
        polygon_twice_area_mm2([(0, 0), (10**400, 0), (0, 10)])
    assert info.value.code == "invalid_coordinate"


@pytest.mark.parametrize("value", [float("nan"), float("inf")])
def test_non_finite_is_rejected(value):
    with pytest.raises(GeometryError):
        polygon_twice_area_mm2([(0, 0), (value, 0), (0, 10)])


@pytest.mark.parametrize("case", GOLDEN["upgrades"], ids=lambda c: c["name"])
def test_upgrade(case):
    before = json.dumps(case["from"])
    assert upgrade_model(case["from"]) == case["to"]
    assert json.dumps(case["from"]) == before


def test_unknown_version_is_refused():
    with pytest.raises(ValueError):
        upgrade_model({"schemaVersion": 99})
