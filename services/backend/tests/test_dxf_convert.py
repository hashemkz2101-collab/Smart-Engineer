"""Conversion rules between the model and DXF primitives (no DXF library needed)."""
import json
import math
from pathlib import Path

import pytest

from app.modules.building_model.schema import BuildingModel, check_model, empty_model
from app.modules.dxf_exchange import convert
from app.modules.dxf_exchange.convert import DxfError


def p(x, y):
    return {"x": x, "y": y}


def drawing(number, kind, layer="layer-0", **extra):
    return {"id": f"d{number}", "type": kind, "layerId": layer, "levelId": None,
            "locked": False, **extra}


def sample() -> BuildingModel:
    data = empty_model()
    data["drawings"] = [
        drawing(1, "line", start=p(0, 0), end=p(1000, 500)),
        drawing(2, "polyline", points=[p(0, 0), p(4000, 0), p(4000, 3000)], closed=True),
        drawing(3, "circle", center=p(100, 200), radiusMm=50),
        drawing(4, "arc", center=p(-100, 0), radiusMm=700, startDeg=350.0, endDeg=20.5),
        drawing(5, "curve", points=[p(0, 0), p(1000, 700), p(2000, -100), p(3500, 0)],
                closed=False),
        drawing(6, "curve", points=[p(0, 0), p(1000, 0), p(1000, 1000), p(0, 1000)],
                closed=True),
        drawing(7, "curve", points=[p(0, 0), p(10, 10)], closed=False),
        # open shapes that end where they start must stay open
        drawing(8, "curve", points=[p(0, 0), p(900, 0), p(900, 900), p(0, 0)], closed=False),
        drawing(9, "polyline", points=[p(0, 0), p(900, 0), p(900, 900), p(0, 0)], closed=False),
    ]
    return BuildingModel.model_validate(data)


def geometry(drawings) -> list:
    return [{k: v for k, v in d.items() if k not in ("id", "layerId", "levelId", "locked")}
            for d in drawings]


def convert_one(item, unit="mm"):
    model, report = convert.import_primitives(
        BuildingModel.model_validate(empty_model()), [], [{"layer": "A", **item}], unit)
    return geometry(model.model_dump(mode="json")["drawings"]), report


def test_round_trip_through_primitives_keeps_every_drawing():
    original = sample()
    layers, primitives = convert.model_to_primitives(original)
    empty = BuildingModel.model_validate(empty_model())
    result, report = convert.import_primitives(empty, layers, primitives, "mm")
    assert report["skipped"] == {} and report["notes"] == {}
    assert geometry(result.model_dump(mode="json")["drawings"]) == \
        geometry(original.model_dump(mode="json")["drawings"])
    assert check_model(result) == []


def test_import_adds_to_a_copy_and_reuses_unlocked_layers():
    model = sample()
    before = model.model_dump(mode="json")
    layers, primitives = convert.model_to_primitives(model)
    merged, report = convert.import_primitives(model, layers, primitives, "mm")
    assert model.model_dump(mode="json") == before
    assert report["layers_added"] == [] and len(merged.drawings) == 18
    locked = BuildingModel.model_validate(
        {**before, "layers": [{**before["layers"][0], "locked": True}]})
    merged, report = convert.import_primitives(locked, layers, primitives, "mm")
    assert len(report["layers_added"]) == 1
    assert all(d.layerId != "layer-0" for d in merged.drawings[9:])


def test_curve_formula_matches_the_typescript_engine():
    engine = Path(__file__).parents[3] / "packages/cad-engine/src/primitives.ts"
    source = engine.read_text("utf-8")
    for line in ("c1: { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 }",
                 "c2: { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 }"):
        assert line in source


def test_layer_names_are_made_legal_and_unique():
    data = empty_model()
    base = data["layers"][0]
    data["layers"] = [{**base, "id": str(i), "name": name}
                      for i, name in enumerate(["a/b", "A_B", "0", "SE-SITE", "دیوارها"])]
    layers, _ = convert.model_to_primitives(BuildingModel.model_validate(data))
    assert [x["name"] for x in layers] == ["a_b", "A_B_2", "0_2", "SE-SITE_2", "دیوارها"]


def test_site_and_walls_are_exported_as_closed_outlines():
    data = empty_model()
    data["site"]["boundary"] = [p(0, 0), p(10000, 0), p(10000, 8000)]
    data["levels"] = [{"id": "g", "name": "G", "elevationMm": 0, "hidden": False, "locked": False}]
    data["elements"] = [{"id": "w", "type": "wall", "levelId": "g", "locked": False,
                         "approval": "unapproved", "start": p(0, 0), "end": p(4000, 0),
                         "thicknessMm": 200, "heightMm": 3000}]
    _, primitives = convert.model_to_primitives(BuildingModel.model_validate(data))
    assert [x["layer"] for x in primitives] == ["SE-SITE", "SE-WALLS"]
    assert primitives[1]["points"] == [(0, 100), (4000, 100), (4000, -100), (0, -100)]


def test_axes_are_exported_as_lines_with_labels_on_their_own_layer():
    data = empty_model()
    data["axes"] = [{"id": "a", "label": "A", "start": p(0, 0), "end": p(10000, 0)},
                    {"id": "b", "label": "1", "start": p(0, -500), "end": p(0, 9500)}]
    layers, primitives = convert.model_to_primitives(BuildingModel.model_validate(data))
    assert layers[1]["name"] == "SE-AXES" and len(layers) == 2
    assert [(x["type"], x["layer"]) for x in primitives] == [("line", "SE-AXES"), ("text", "SE-AXES")] * 2
    assert primitives[0]["points"] == [(0, 0), (10000, 0)]
    assert primitives[1]["text"] == "A" and primitives[1]["center"] is True
    assert primitives[1]["position"] == (-400, 0)  # beyond the start, along the axis
    assert primitives[3]["position"] == (0, -900)


def test_a_user_layer_cannot_take_the_axes_layer_name():
    data = empty_model()
    data["layers"][0]["name"] = "se-axes"
    data["axes"] = [{"id": "a", "label": "A", "start": p(0, 0), "end": p(1, 0)}]
    layers, _ = convert.model_to_primitives(BuildingModel.model_validate(data))
    assert [x["name"] for x in layers] == ["se-axes_2", "SE-AXES"]


@pytest.mark.parametrize("unit,expected", [("mm", 2), ("cm", 20), ("m", 2000), ("in", 51),
                                           ("ft", 610)])
def test_units_scale_coordinates(unit, expected):
    result, _ = convert_one({"type": "line", "points": [(0, 0), (2, 0)]}, unit)
    assert result[0]["end"] == p(expected, 0)


def test_units_are_never_guessed():
    for insunits in (None, 0, 3, 99):
        with pytest.raises(DxfError, match="units_required"):
            convert.resolve_units(insunits, None)
    assert convert.resolve_units(6, None) == ("m", "file")
    assert convert.resolve_units(0, "cm") == ("cm", "user")
    with pytest.raises(DxfError, match="unknown_units"):
        convert.resolve_units(4, "yard")
    assert convert.declared_insunits(b"  9\r\n$INSUNITS\r\n 70\r\n     6\r\n") == 6
    assert convert.declared_insunits(b"0\nEOF\n") is None


@pytest.mark.parametrize("bulge", [0.4142135623730951, -0.4142135623730951, 1.0, -2.0])
def test_bulge_becomes_the_matching_arc(bulge):
    result, report = convert_one({"type": "lwpolyline", "closed": False,
                                  "points": [(0, 0, bulge), (2000, 0, 0)]})
    arc = result[0]
    assert report["notes"]["polylines_with_arcs_split"] == 1 and arc["type"] == "arc"
    sweep = (arc["endDeg"] - arc["startDeg"]) % 360
    assert sweep == pytest.approx(abs(4 * math.degrees(math.atan(bulge))), abs=1e-4)
    middle = math.radians(arc["startDeg"] + sweep / 2)
    x = arc["center"]["x"] + arc["radiusMm"] * math.cos(middle)
    y = arc["center"]["y"] + arc["radiusMm"] * math.sin(middle)
    # a positive bulge runs counter-clockwise, so it passes below a chord going right
    assert (x, y) == (pytest.approx(1000, abs=2), pytest.approx(-bulge * 1000, abs=2))


def test_downward_normal_is_mirrored():
    down = (0.0, 0.0, -1.0)
    result, _ = convert_one({"type": "arc", "center": (1000, 0, 0), "radius": 100,
                             "start": 0, "end": 90, "extrusion": down})
    assert result[0] == {"type": "arc", "center": p(-1000, 0), "radiusMm": 100,
                         "startDeg": 90, "endDeg": 180}
    result, _ = convert_one({"type": "lwpolyline", "closed": False, "extrusion": down,
                             "points": [(0, 0, 1.0), (2000, 0, 0)]})
    assert result[0]["center"] == p(-1000, 0)
    middle = (result[0]["startDeg"] + 90) % 360
    assert middle == pytest.approx(270)


def test_losses_are_reported_not_hidden():
    items = [
        {"type": "line", "layer": "A", "points": [(0, 0), (0.2, 0)]},
        {"type": "line", "layer": "A", "points": [(0, 0), (1e12, 0)]},
        {"type": "line", "layer": "A", "points": [(0, 0), (float("nan"), 0)]},
        {"type": "circle", "layer": "A", "center": (0, 0, 0), "radius": 5,
         "extrusion": (1.0, 0.0, 0.0)},
        {"type": "unsupported", "layer": "A", "name": "TEXT"},
        {"type": "line", "layer": "A", "points": [(0, 0), (10.4, 0)], "has_z": True},
    ]
    model, report = convert.import_primitives(
        BuildingModel.model_validate(empty_model()), [], items, "mm")
    assert report["imported"] == 1 and len(model.drawings) == 1
    assert report["skipped"] == {"LINE:degenerate": 1, "LINE:coordinate_out_of_range": 2,
                                 "CIRCLE:tilted_plane": 1, "TEXT": 1}
    assert report["notes"] == {"coordinates_rounded_to_mm": 1, "3d_geometry_flattened": 1}
    json.dumps(report)


def test_foreign_spline_is_approximated():
    result, report = convert_one({
        "type": "spline", "degree": 2, "controls": [(0, 0), (5, 9), (10, 0)], "knots": [],
        "rational": False, "flattened": [(0, 0), (5, 4), (10, 0)]})
    assert result[0]["type"] == "polyline" and report["notes"]["curves_approximated"] == 1


def test_long_paths_are_split_without_losing_points():
    points = [(i, i % 2) for i in range(12_001)]
    result, report = convert_one({"type": "path", "points": points})
    assert report["notes"]["long_paths_split"] == 1
    assert [len(d["points"]) for d in result] == [5000, 5000, 2003]
    assert result[0]["points"][-1] == result[1]["points"][0]


def test_nothing_usable_and_too_much_are_refused():
    with pytest.raises(DxfError, match="nothing_to_import"):
        convert_one({"type": "unsupported", "name": "HATCH"})
    line = {"type": "line", "layer": "A", "points": [(0, 0), (1, 0)]}
    with pytest.raises(DxfError, match="too_many_drawings"):
        convert.import_primitives(
            BuildingModel.model_validate(empty_model()), [], [line] * 20_001, "mm")


def test_text_and_dimension_are_exported_as_plain_geometry():
    data = empty_model()
    data["drawings"] = [
        drawing(1, "text", position=p(1000, 2000), text="اتاق", heightMm=250, rotationDeg=90.0),
        drawing(2, "dimension", start=p(0, 0), end=p(4000, 0), offsetMm=600),
        drawing(3, "dimension", start=p(0, 0), end=p(-3000, -4000), offsetMm=0),
    ]
    model = BuildingModel.model_validate(data)
    assert check_model(model) == []
    _, out = convert.model_to_primitives(model)
    assert out[0] == {"layer": out[0]["layer"], "type": "text", "position": (1000, 2000), "text": "اتاق",
                      "height": 250, "rotation": 90.0, "center": False}
    lines = [o["points"] for o in out[1:4] if o["type"] == "line"]
    assert lines == [[(0, 0), (0, 600)], [(4000, 0), (4000, 600)], [(0, 600), (4000, 600)]]
    label = out[4]
    assert (label["text"], label["position"], label["rotation"], label["center"]) == \
        ("4.000", (2000.0, 600.0), 0.0, True)
    diagonal = out[-1]  # 3-4-5 triangle: length 5, pointing down-left so the figure is turned upright
    assert diagonal["text"] == "5.000" and 0 <= diagonal["rotation"] < 360
    assert round(diagonal["rotation"], 3) == round((math.degrees(math.atan2(-4, -3)) + 180) % 360, 3)


def test_dimension_math_matches_the_typescript_engine():
    # same numbers as the dimension test in packages/cad-engine/test/engine.test.ts
    data = empty_model()
    data["drawings"] = [drawing(1, "dimension", start=p(0, 0), end=p(4000, 0), offsetMm=600)]
    parts = convert.dimension_parts(BuildingModel.model_validate(data).drawings[0])
    assert parts[2]["points"] == [(0, 600), (4000, 600)]


def test_text_import_converts_height_rotation_and_joins_lines():
    drawings, report = convert_one({"type": "text", "position": (1, 2, 0), "text": "اتاق\nخواب\x00",
                                    "height": 0.25, "rotation": -90.0, "approximate": True}, unit="m")
    assert drawings == [{"type": "text", "position": {"x": 1000, "y": 2000}, "text": "اتاق خواب",
                         "heightMm": 250, "rotationDeg": 270.0}]
    assert report["notes"] == {"text_anchor_approximate": 1}


def test_text_that_cannot_be_kept_is_reported():
    items = [
        {"type": "line", "layer": "A", "points": [(0, 0), (10, 0)]},
        {"type": "text", "layer": "A", "position": (0, 0, 0), "text": "  \n ", "height": 5, "rotation": 0},
        {"type": "text", "layer": "A", "position": (0, 0, 0), "text": "x", "height": 0, "rotation": 0},
        {"type": "text", "layer": "A", "position": (0, 0, 0), "text": "x", "height": 5, "rotation": 0,
         "extrusion": (0.0, 0.0, -1.0)},
        {"type": "text", "layer": "A", "position": (0, 0, 0), "text": "y" * 600, "height": 5, "rotation": 0},
    ]
    model, report = convert.import_primitives(
        BuildingModel.model_validate(empty_model()), [], items, "mm")
    assert report["skipped"] == {"TEXT:degenerate": 2, "TEXT:mirrored_text": 1}
    assert report["notes"] == {"text_truncated": 1}
    assert [d.type for d in model.drawings] == ["line", "text"]
    assert len(model.drawings[1].text) == 500


def _wall(id, x1, y1, x2, y2, level="g", thickness=200):
    return {"id": id, "type": "wall", "levelId": level, "locked": False, "approval": "unapproved",
            "start": p(x1, y1), "end": p(x2, y2), "thicknessMm": thickness, "heightMm": 3000}


def _wall_polylines(*walls):
    data = empty_model()
    data["levels"] = [{"id": "g", "name": "G", "elevationMm": 0, "hidden": False, "locked": False}, {"id": "u", "name": "U", "elevationMm": 3000, "hidden": False, "locked": False}]
    data["elements"] = list(walls)
    _, primitives = convert.model_to_primitives(BuildingModel.model_validate(data))
    return [x for x in primitives if x["layer"] == "SE-WALLS"]


def test_walls_that_meet_are_exported_as_one_outline_without_inner_lines():
    # an L is one closed outline with a mitred outer corner
    (l_shape,) = _wall_polylines(_wall("a", 0, 0, 4000, 0), _wall("b", 4000, 0, 4000, 3000))
    assert l_shape["closed"] is True
    assert set(l_shape["points"]) == {(0, 100), (3900, 100), (3900, 3000), (4100, 3000), (4100, -100), (0, -100)}
    # four walls meeting in one point, and two walls crossing: the same plus-shaped outline
    star = _wall_polylines(_wall("e", 0, 0, 1000, 0), _wall("n", 0, 0, 0, 1000),
                           _wall("w", 0, 0, -1000, 0), _wall("s", 0, 0, 0, -1000))
    crossing = _wall_polylines(_wall("h", -1000, 0, 1000, 0), _wall("v", 0, -1000, 0, 1000))
    for result in (star, crossing):
        assert len(result) == 1 and result[0]["closed"] is True and len(result[0]["points"]) == 12
        assert {abs(x) for x, _ in result[0]["points"]} == {100, 1000}
    # a T is cut back to the face of the host wall: one outline of 8 corners
    (tee,) = _wall_polylines(_wall("h", 0, 0, 6000, 0), _wall("t", 3000, 3000, 3000, 0))
    assert len(tee["points"]) == 8 and (2900, 100) in tee["points"] and (3100, 100) in tee["points"]


def test_separate_walls_and_walls_on_other_levels_stay_separate_outlines():
    result = _wall_polylines(_wall("a", 0, 0, 4000, 0), _wall("b", 0, 5000, 4000, 5000))
    assert [len(x["points"]) for x in result] == [4, 4] and all(x["closed"] for x in result)
    over = _wall_polylines(_wall("a", 0, 0, 4000, 0), _wall("b", 0, 0, 4000, 0, level="u"))
    assert len(over) == 2


def _opening(id, wall="w", type="door", offset=1000, width=900, hinge="start", swing="left"):
    return {"id": id, "type": type, "wallId": wall, "locked": False, "offsetMm": offset, "widthMm": width,
            "heightMm": 2100 if type == "door" else 1200, "sillMm": 0 if type == "door" else 900,
            "hinge": hinge, "swing": swing}


def _model_with(walls, openings):
    data = empty_model()
    data["levels"] = [{"id": "g", "name": "G", "elevationMm": 0, "hidden": False, "locked": False}]
    data["elements"] = list(walls)
    data["openings"] = list(openings)
    model = BuildingModel.model_validate(data)
    assert check_model(model) == []
    return model


def _length(lines):
    return sum(math.dist(a, b) for points, closed in lines
               for a, b in zip(points, points[1:] + (points[:1] if closed else [])))


def test_wall_pieces_and_edges_stop_at_the_jambs_of_an_opening():
    # the same numbers as the "wall pieces and edges" test of the TypeScript engine
    from app.modules.dxf_exchange.walls import wall_outlines, wall_pieces, wall_polylines
    wall = _model_with([_wall("w", 0, 0, 4000, 0)], [_opening("o")])
    w, o = wall.elements[0], wall.openings
    outline = wall_outlines(wall.elements)["w"]
    assert len(wall_pieces(w, outline, o)) == 2
    assert len(wall_pieces(w, outline, [])) == 1
    assert _length(wall_polylines(wall.elements)) == 8400
    assert _length(wall_polylines(wall.elements, o)) == 8400 - 1800 + 400
    # an opening at the very end leaves one piece; touching openings leave no sliver between them
    at_end = _model_with([_wall("w", 0, 0, 4000, 0)], [_opening("a", offset=0)])
    assert len(wall_pieces(w, outline, at_end.openings)) == 1
    touching = _model_with([_wall("w", 0, 0, 4000, 0)], [_opening("a", offset=500), _opening("b", offset=1400)])
    assert len(wall_pieces(w, outline, touching.openings)) == 2


def test_a_mitred_end_is_kept_on_the_first_and_last_piece():
    from app.modules.dxf_exchange.walls import wall_outlines, wall_pieces
    model = _model_with([_wall("w", 0, 0, 4000, 0), _wall("b", 4000, 0, 4000, 3000)], [_opening("o", offset=500)])
    outline = wall_outlines(model.elements)["w"]
    pieces = wall_pieces(model.elements[0], outline, model.openings)
    assert any(abs(x - 4100) < 1e-6 and abs(y + 100) < 1e-6 for x, y in pieces[1])


def test_opening_symbols_match_the_typescript_engine():
    from app.modules.dxf_exchange.walls import opening_symbol
    model = _model_with([_wall("w", 0, 0, 4000, 0)], [
        _opening("win", type="window", offset=1000, width=1200),
        _opening("d1", offset=2500), _opening("d2", offset=3400, width=600, hinge="end", swing="right")])
    w = model.elements[0]
    win, left, right = (opening_symbol(w, o) for o in model.openings)
    assert win == ([((1000, 100), (2200, 100)), ((1000, 0), (2200, 0)), ((1000, -100), (2200, -100))], [])
    assert left == ([((2500, 100), (2500, 1000))], [((2500, 100), 900, 0.0, 90.0)])
    assert right == ([((4000, -100), (4000, -700))], [((4000, -100), 600, 180.0, 90.0)])


def test_openings_are_exported_on_their_own_layer_as_lines_and_arcs():
    model = _model_with([_wall("w", 0, 0, 4000, 0)], [_opening("d"), _opening("win", type="window", offset=2000)])
    layers, primitives = convert.model_to_primitives(model)
    assert [x["name"] for x in layers][-2:] == ["SE-WALLS", "SE-OPENINGS"]
    mine = [x for x in primitives if x["layer"] == "SE-OPENINGS"]
    assert [x["type"] for x in mine] == ["line", "arc", "line", "line", "line"]
    arc = mine[1]
    assert (arc["center"], arc["radius"], arc["start"], arc["end"]) == ((1000.0, 100.0), 900, 0.0, 90.0)
    # no openings, no layer; a layer of the user's with that name is renamed
    plain, _ = convert.model_to_primitives(_model_with([_wall("w", 0, 0, 4000, 0)], []))
    assert [x["name"] for x in plain][-1] == "SE-WALLS"
    data = empty_model()
    data["layers"][0]["name"] = "se-openings"
    names = [x["name"] for x in convert.model_to_primitives(BuildingModel.model_validate(data))[0]]
    assert names == ["se-openings_2"]


def _dimension(first, second, through, rotated=False, angle=0.0, **extra):
    return {"type": "dimension", "points": [first + (0.0,), second + (0.0,)], "through": through + (0.0,),
            "rotated": rotated, "angle": angle, **extra}


def test_aligned_dimension_is_imported_with_its_offset():
    # the dimension line passes 300 to the left of start -> end (the left of a rightward line is up)
    drawings, _ = convert_one(_dimension((0.0, 0.0), (4000.0, 0.0), (1000.0, 300.0)))
    assert drawings == [{"type": "dimension", "start": p(0, 0), "end": p(4000, 0), "offsetMm": 300}]
    below, _ = convert_one(_dimension((0.0, 0.0), (4000.0, 0.0), (2000.0, -450.0)))
    assert below[0]["offsetMm"] == -450
    # the offset is the distance across the line, whatever the direction and the unit
    diagonal, _ = convert_one(_dimension((0.0, 0.0), (3.0, 4.0), (-0.8, 0.6)), unit="m")
    assert diagonal == [{"type": "dimension", "start": p(0, 0), "end": p(3000, 4000), "offsetMm": 1000}]


def test_linear_dimension_is_read_only_when_parallel_to_its_points():
    parallel, _ = convert_one(_dimension((0.0, 0.0), (4000.0, 0.0), (0.0, 200.0), rotated=True, angle=0.0))
    assert parallel[0]["offsetMm"] == 200
    along_back, _ = convert_one(_dimension((0.0, 0.0), (4000.0, 0.0), (0.0, 200.0), rotated=True, angle=180.0))
    assert along_back[0]["offsetMm"] == 200
    with pytest.raises(DxfError) as error:  # nothing else imported, so the whole file has nothing to read
        convert_one(_dimension((0.0, 0.0), (4000.0, 3000.0), (0.0, 200.0), rotated=True, angle=0.0))
    assert error.value.code == "nothing_to_import"
    # the same one next to a line: the line is imported and the dimension is reported
    _, report = convert.import_primitives(
        BuildingModel.model_validate(empty_model()), [],
        [{"layer": "A", "type": "line", "points": [(0.0, 0.0, 0.0), (1.0, 0.0, 0.0)]},
         {"layer": "A", **_dimension((0.0, 0.0), (4000.0, 3000.0), (0.0, 200.0), rotated=True, angle=0.0)}], "mm")
    assert report["skipped"] == {"DIMENSION:dimension_not_aligned": 1}


def _axis_items(label="A", start=(0.0, 0.0), end=(10000.0, 0.0), layer="SE-AXES", at=None):
    ux = (end[0] - start[0]) / math.dist(start, end)
    uy = (end[1] - start[1]) / math.dist(start, end)
    where = at or (start[0] - ux * 400, start[1] - uy * 400)
    return [{"layer": layer, "type": "line", "points": [start + (0.0,), end + (0.0,)]},
            {"layer": layer, "type": "text", "position": where + (0.0,), "text": label, "height": 250.0,
             "rotation": 0.0, "approximate": True}]


def test_axes_written_by_this_program_come_back_as_axes():
    _, exported = convert.model_to_primitives(BuildingModel.model_validate({
        **empty_model(), "axes": [{"id": "a", "label": "A", "start": p(0, 0), "end": p(10000, 0)},
                                  {"id": "b", "label": "1", "start": p(0, -500), "end": p(0, 9500)}]}))
    # what the DXF reader hands over: lines with 3D points, texts with the position of their alignment point
    items = [{**x, "points": [q + (0.0,) for q in x["points"]]} if x["type"] == "line" else {**x, "approximate": True}
             for x in exported if x["layer"] == "SE-AXES"]
    model, report = convert.import_primitives(BuildingModel.model_validate(empty_model()), [], items, "mm")
    assert [(a.label, a.start.model_dump(), a.end.model_dump()) for a in model.axes] == [
        ("A", p(0, 0), p(10000, 0)), ("1", p(0, -500), p(0, 9500))]
    assert model.drawings == [] and report["axes_added"] == 2 and report["imported"] == 0
    assert report["bounds_mm"] == [0, -500, 10000, 9500]
    assert check_model(model) == []


def test_axis_without_its_label_or_with_a_taken_one_is_imported_as_plain_geometry():
    base = BuildingModel.model_validate({**empty_model(), "axes": [
        {"id": "x", "label": "A", "start": p(0, 0), "end": p(5, 0)}]})
    far = _axis_items("B", at=(500.0, 500.0))  # the text is not where the export puts a label
    taken = _axis_items(" a ", start=(0.0, 100.0), end=(10000.0, 100.0))  # compared without case and spaces
    long = _axis_items("X" * 21, start=(0.0, 200.0), end=(10000.0, 200.0))
    on_other_layer = _axis_items("C", start=(0.0, 300.0), end=(10000.0, 300.0), layer="grid")
    model, report = convert.import_primitives(base, [], far + taken + long + on_other_layer, "mm")
    assert len(model.axes) == 1 and report["axes_added"] == 0
    assert sorted(d.type for d in model.drawings) == ["line"] * 4 + ["text"] * 4
    assert check_model(model) == []


def test_import_into_a_level_puts_the_drawings_on_it():
    data = empty_model()
    data["levels"] = [{"id": "g", "name": "G", "elevationMm": 0, "hidden": False, "locked": False},
                      {"id": "h", "name": "H", "elevationMm": 3000, "hidden": True, "locked": False},
                      {"id": "k", "name": "K", "elevationMm": 6000, "hidden": False, "locked": True}]
    base = BuildingModel.model_validate(data)
    line = [{"layer": "A", "type": "line", "points": [(0.0, 0.0, 0.0), (1000.0, 0.0, 0.0)]}]
    model, _ = convert.import_primitives(base, [], line, "mm", level_id="g")
    assert [d.levelId for d in model.drawings] == ["g"] and check_model(model) == []
    model, _ = convert.import_primitives(base, [], line, "mm")
    assert [d.levelId for d in model.drawings] == [None]
    for level, code in (("nope", "unknown_level"), ("h", "level_hidden"), ("k", "level_locked")):
        with pytest.raises(DxfError) as error:
            convert.import_primitives(base, [], line, "mm", level_id=level)
        assert error.value.code == code
