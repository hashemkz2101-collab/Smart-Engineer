"""Real DXF files written and read with ezdxf."""
import io

import pytest

pytest.importorskip("ezdxf")

import ezdxf  # noqa: E402

from app.modules.building_model.schema import BuildingModel, check_model, empty_model  # noqa: E402
from app.modules.dxf_exchange.convert import (  # noqa: E402
    DxfError, declared_insunits, import_primitives, model_to_primitives,
)
from app.modules.dxf_exchange.dxf_io import read_dxf, write_dxf  # noqa: E402
from test_dxf_convert import _model_with, _opening, _wall, geometry, sample  # noqa: E402


def empty() -> BuildingModel:
    return BuildingModel.model_validate(empty_model())


def to_bytes(doc) -> bytes:
    stream = io.StringIO()
    doc.write(stream)
    return stream.getvalue().encode("utf-8")


def load(data: bytes, unit: str = "mm"):
    layers, primitives = read_dxf(data, unit)
    return import_primitives(empty(), layers, primitives, unit)


def dump(model) -> list:
    return model.model_dump(mode="json")["drawings"]


def test_file_round_trip_keeps_geometry_layers_and_units():
    data = sample().model_dump(mode="json")
    data["layers"].append({"id": "hidden", "name": "دیوارها", "color": "#ff8800",
                           "visible": False, "locked": True})
    data["drawings"][0]["layerId"] = "hidden"
    original = BuildingModel.model_validate(data)
    written = write_dxf(*model_to_primitives(original))
    assert declared_insunits(written) == 4
    result, report = load(written)
    assert report["skipped"] == {} and report["notes"] == {}
    assert geometry(dump(result)) == geometry(dump(original))
    layer = next(x for x in result.layers if x.name == "دیوارها")
    assert (layer.color, layer.visible, layer.locked) == ("#ff8800", False, True)
    assert result.drawings[0].layerId == layer.id


def test_written_file_passes_the_library_audit():
    data = write_dxf(*model_to_primitives(sample()))
    doc = ezdxf.read(io.StringIO(data.decode("utf-8")))
    assert not doc.audit().has_errors
    assert len(doc.modelspace()) == len(sample().drawings)


def test_blocks_units_and_unsupported_entities():
    doc = ezdxf.new("R2018")
    doc.units = ezdxf.units.M
    doc.layers.add("A")
    block = doc.blocks.new("B")
    block.add_line((0, 0), (1, 0))
    space = doc.modelspace()
    space.add_blockref("B", (10, 5), dxfattribs={"layer": "A"})
    space.add_text("hello")
    data = to_bytes(doc)
    assert declared_insunits(data) == 6
    result, report = load(data, "m")
    line = dump(result)[0]
    assert (line["start"], line["end"]) == ({"x": 10000, "y": 5000}, {"x": 11000, "y": 5000})
    assert next(x.name for x in result.layers if x.id == line["layerId"]) == "A"
    assert report["skipped"] == {}
    hello = next(d for d in dump(result) if d["type"] == "text")
    assert (hello["text"], hello["heightMm"], hello["position"]) == ("hello", 2500, {"x": 0, "y": 0})  # ezdxf default text height is 2.5 units (m here)


def test_mirrored_block_and_bulged_polyline():
    doc = ezdxf.new("R2018")
    block = doc.blocks.new("B")
    block.add_arc((100, 0), 10, 0, 90)
    doc.modelspace().add_blockref("B", (0, 0), dxfattribs={"xscale": -1})
    doc.modelspace().add_lwpolyline([(0, 0, 1), (200, 0, 0)], format="xyb")
    result, _ = load(to_bytes(doc))
    mirrored, bulge = dump(result)
    assert mirrored["center"] == {"x": -100, "y": 0}
    assert (mirrored["startDeg"], mirrored["endDeg"]) == (90, 180)
    assert bulge["center"] == {"x": 100, "y": 0} and bulge["radiusMm"] == 100
    assert (bulge["startDeg"], bulge["endDeg"]) == (180, 0)


def test_old_polyline_ellipse_and_foreign_spline():
    doc = ezdxf.new("R2018")
    space = doc.modelspace()
    space.add_polyline2d([(0, 0), (100, 0), (100, 100)])
    space.add_ellipse((0, 0), major_axis=(500, 0), ratio=0.5)
    space.add_spline([(0, 0), (100, 200), (300, 0), (400, 100)])
    result, report = load(to_bytes(doc))
    assert report["skipped"] == {}
    assert len(result.drawings) == 3 and report["notes"]["curves_approximated"] == 2


def test_nested_blocks_are_bounded():
    doc = ezdxf.new("R2018")
    leaf = doc.blocks.new("L0")
    leaf.add_line((0, 0), (1, 0))
    for level in range(1, 7):
        block = doc.blocks.new(f"L{level}")
        for i in range(10):
            block.add_blockref(f"L{level - 1}", (i * 10, level * 10))
    doc.modelspace().add_blockref("L6", (0, 0))
    with pytest.raises(DxfError, match="too_many_entities"):
        read_dxf(to_bytes(doc), "mm")


@pytest.mark.parametrize("data,code", [
    (b"AutoCAD Binary DXF\r\n\x1a\x00", "binary_dxf_not_supported"),
    (b"this is not a drawing", "invalid_dxf"),
])
def test_rejects_what_it_cannot_read(data, code):
    with pytest.raises(DxfError, match=code):
        read_dxf(data, "mm")


def test_text_and_dimension_reach_the_file_and_pass_the_audit():
    data = empty_model()
    base = {"layerId": "layer-0", "levelId": None, "locked": False}
    data["drawings"] = [
        {"id": "t", "type": "text", "position": {"x": 1000, "y": 2000}, "text": "اتاق خواب",
         "heightMm": 250, "rotationDeg": 90.0, **base},
        {"id": "m", "type": "dimension", "start": {"x": 0, "y": 0}, "end": {"x": 4000, "y": 0},
         "offsetMm": 600, **base},
    ]
    written = write_dxf(*model_to_primitives(BuildingModel.model_validate(data)))
    doc = ezdxf.read(io.StringIO(written.decode("utf-8")))
    assert not doc.audit().has_errors
    texts = [e for e in doc.modelspace() if e.dxftype() == "TEXT"]
    assert sorted(e.dxf.text for e in texts) == ["4.000", "اتاق خواب"]
    note = next(e for e in texts if e.dxf.text == "اتاق خواب")
    assert (note.dxf.height, note.dxf.rotation) == (250, 90)
    assert [e.dxftype() for e in doc.modelspace()].count("LINE") == 3


def test_text_and_mtext_are_imported():
    doc = ezdxf.new("R2018")
    doc.units = ezdxf.units.M
    doc.layers.add("A")
    space = doc.modelspace()
    space.add_text("اتاق", height=0.2, rotation=90, dxfattribs={"layer": "A"}).set_placement((1, 2))
    centred = space.add_text("mid", height=0.1)
    centred.set_placement((3, 4), align=ezdxf.enums.TextEntityAlignment.MIDDLE_CENTER)
    space.add_mtext("a\\Pb", dxfattribs={"insert": (5, 6), "char_height": 0.5, "attachment_point": 7})
    result, report = load(to_bytes(doc), "m")
    texts = {d["text"]: d for d in dump(result) if d["type"] == "text"}
    assert set(texts) == {"اتاق", "mid", "a b"}
    room = texts["اتاق"]
    assert (room["position"], room["heightMm"], room["rotationDeg"]) == ({"x": 1000, "y": 2000}, 200, 90.0)
    assert texts["a b"]["position"] == {"x": 5000, "y": 6000} and texts["a b"]["heightMm"] == 500
    assert report["notes"] == {"text_anchor_approximate": 1}  # only the centred text
    assert report["skipped"] == {}
    assert check_model(result) == []


def test_doors_and_windows_are_written_as_lines_and_arcs_that_pass_the_audit():
    model = _model_with([_wall("w", 0, 0, 4000, 0)], [_opening("d"), _opening("win", type="window", offset=2000)])
    doc = ezdxf.read(io.StringIO(write_dxf(*model_to_primitives(model)).decode("utf-8")))
    assert not doc.audit().has_errors
    on_layer = [e for e in doc.modelspace() if e.dxf.layer == "SE-OPENINGS"]
    assert sorted(e.dxftype() for e in on_layer) == ["ARC", "LINE", "LINE", "LINE", "LINE"]
    (arc,) = [e for e in on_layer if e.dxftype() == "ARC"]
    assert (arc.dxf.radius, arc.dxf.start_angle, arc.dxf.end_angle) == (900, 0, 90)
    walls = [e for e in doc.modelspace() if e.dxf.layer == "SE-WALLS"]
    assert len(walls) == 3  # three solid pieces: before the door, between door and window, after the window


def _import(doc_or_bytes, **options):
    data = doc_or_bytes
    if not isinstance(data, bytes):
        stream = io.StringIO()
        data.write(stream)
        data = stream.getvalue().encode("utf-8")
    layers, primitives = read_dxf(data, "mm")
    return import_primitives(BuildingModel.model_validate(empty_model()), layers, primitives, "mm", **options)


def test_aligned_and_linear_dimensions_of_a_real_file_are_imported():
    doc = ezdxf.new("R2018")
    doc.units = ezdxf.units.MM
    space = doc.modelspace()
    aligned = space.add_aligned_dim(p1=(0, 0), p2=(4000, 0), distance=300)
    aligned.render()
    linear = space.add_linear_dim(base=(0, -250), p1=(0, 0), p2=(4000, 0), angle=0)
    linear.render()
    across = space.add_linear_dim(base=(5000, 0), p1=(0, 0), p2=(4000, 3000), angle=90)  # measures the height only
    across.render()
    model, report = _import(doc)
    found = {(d.start.x, d.start.y, d.end.x, d.end.y, d.offsetMm) for d in model.drawings if d.type == "dimension"}
    # the sign of the first offset is the one the library gives the point the dimension line passes through
    expected = round(aligned.dimension.dxf.defpoint.y)
    assert found == {(0, 0, 4000, 0, expected), (0, 0, 4000, 0, -250)}
    assert report["skipped"].get("DIMENSION:dimension_not_aligned") == 1
    assert check_model(model) == []


def test_axes_exported_by_this_program_come_back_from_a_real_file():
    original = BuildingModel.model_validate({**empty_model(), "axes": [
        {"id": "a", "label": "A", "start": {"x": 0, "y": 0}, "end": {"x": 10000, "y": 0}},
        {"id": "b", "label": "1", "start": {"x": 0, "y": -500}, "end": {"x": 0, "y": 9500}}]})
    model, report = _import(write_dxf(*model_to_primitives(original)))
    assert sorted((a.label, a.start.x, a.start.y, a.end.x, a.end.y) for a in model.axes) == [
        ("1", 0, -500, 0, 9500), ("A", 0, 0, 10000, 0)]
    assert report["axes_added"] == 2 and not model.drawings


def test_import_into_a_level_of_a_real_file():
    doc = ezdxf.new("R2018")
    doc.units = ezdxf.units.MM
    doc.modelspace().add_line((0, 0), (1000, 0))
    data = empty_model()
    data["levels"] = [{"id": "g", "name": "G", "elevationMm": 0, "hidden": False, "locked": False}]
    stream = io.StringIO()
    doc.write(stream)
    layers, primitives = read_dxf(stream.getvalue().encode("utf-8"), "mm")
    model, _ = import_primitives(BuildingModel.model_validate(data), layers, primitives, "mm", level_id="g")
    assert [d.levelId for d in model.drawings] == ["g"]
