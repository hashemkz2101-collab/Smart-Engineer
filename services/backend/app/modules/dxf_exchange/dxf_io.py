"""Reads and writes DXF files with ezdxf and maps them to neutral primitives."""
import io
from itertools import islice

import ezdxf
from ezdxf import colors, recover, units
from ezdxf.enums import TextEntityAlignment

from .convert import UNIT_MM, DxfError

MAX_ENTITIES = 50_000
MAX_BLOCK_DEPTH = 8
MAX_FLAT_POINTS = 20_000
FLATTEN_MM = 1.0


def write_dxf(layers: list, primitives: list) -> bytes:
    """An ASCII DXF R2018 file in millimetres."""
    doc = ezdxf.new("R2018")
    doc.units = units.MM
    for item in layers:
        layer = doc.layers.add(item["name"])
        layer.rgb = tuple(int(item["color"][i:i + 2], 16) for i in (1, 3, 5))
        if not item["visible"]:
            layer.off()
        if item["locked"]:
            layer.lock()
    space = doc.modelspace()
    for p in primitives:
        attributes = {"layer": p["layer"]}
        if p["type"] == "line":
            space.add_line(*p["points"], dxfattribs=attributes)
        elif p["type"] == "polyline":
            space.add_lwpolyline(p["points"], format="xy", close=p["closed"],
                                 dxfattribs=attributes)
        elif p["type"] == "circle":
            space.add_circle(p["center"], p["radius"], dxfattribs=attributes)
        elif p["type"] == "arc":
            space.add_arc(p["center"], p["radius"], p["start"], p["end"], dxfattribs=attributes)
        elif p["type"] == "text":
            # a text anchors at its lower-left corner; a dimension label is centred on its line
            label = space.add_text(p["text"], height=p["height"], rotation=p["rotation"],
                                   dxfattribs=attributes)
            label.set_placement(p["position"], align=TextEntityAlignment.BOTTOM_CENTER
                                if p["center"] else TextEntityAlignment.BOTTOM_LEFT)
        else:
            space.add_open_spline(p["controls"], degree=p["degree"], knots=p["knots"],
                                  dxfattribs=attributes)
    stream = io.StringIO()
    doc.write(stream)
    return stream.getvalue().encode("utf-8")


def _color(layer) -> str:
    rgb = layer.rgb
    if rgb is None:
        index = abs(layer.dxf.get("color", 7))
        rgb = colors.aci2rgb(index) if 1 <= index <= 255 else (230, 233, 236)
    return "#{:02x}{:02x}{:02x}".format(*rgb)


def _flatten(entity, distance: float) -> list:
    points = list(islice(entity.flattening(distance), MAX_FLAT_POINTS + 1))
    if len(points) > MAX_FLAT_POINTS:
        raise DxfError("too_complex")
    return [tuple(p) for p in points]


def _primitive(entity, layer: str, distance: float) -> dict:
    kind = entity.dxftype()
    item = {"layer": layer}
    if entity.dxf.hasattr("extrusion"):
        item["extrusion"] = tuple(entity.dxf.extrusion)
    heights: list = []
    if kind == "LINE":
        points = [tuple(entity.dxf.start), tuple(entity.dxf.end)]
        # a line is stored in world coordinates whatever its normal is
        item.pop("extrusion", None)
        item.update(type="line", points=points)
        heights = [p[2] for p in points]
    elif kind == "LWPOLYLINE":
        item.update(type="lwpolyline", points=[tuple(p) for p in entity.get_points("xyb")],
                    closed=bool(entity.closed))
        heights = [entity.dxf.get("elevation", 0)]
    elif kind == "POLYLINE" and entity.is_2d_polyline:
        points = [(v.dxf.location.x, v.dxf.location.y, v.dxf.get("bulge", 0))
                  for v in entity.vertices]
        # same plane convention as the lightweight polyline
        item.update(type="lwpolyline", points=points, closed=bool(entity.is_closed))
    elif kind in ("CIRCLE", "ARC"):
        center = tuple(entity.dxf.center)
        item.update(type=kind.lower(), center=center, radius=entity.dxf.radius)
        if kind == "ARC":
            item.update(start=entity.dxf.start_angle, end=entity.dxf.end_angle)
        heights = [center[2]]
    elif kind == "SPLINE":
        item.pop("extrusion", None)
        item.update(type="spline", degree=entity.dxf.degree,
                    controls=[tuple(float(v) for v in p) for p in entity.control_points],
                    knots=[float(k) for k in entity.knots], rational=len(entity.weights) > 0,
                    flattened=_flatten(entity, distance))
        heights = [p[2] for p in item["flattened"]]
    elif kind == "TEXT":
        # with an alignment other than bottom-left the file anchors the text at its alignment point
        aligned = bool(entity.dxf.get("halign", 0)) or bool(entity.dxf.get("valign", 0))
        place = entity.dxf.align_point if aligned and entity.dxf.hasattr("align_point") else entity.dxf.insert
        position = tuple(place)
        item.update(type="text", position=position, text=str(entity.dxf.get("text", "")),
                    height=float(entity.dxf.get("height", 0)), rotation=float(entity.dxf.get("rotation", 0)),
                    approximate=aligned)
        heights = [position[2]]
    elif kind == "MTEXT":
        position = tuple(entity.dxf.insert)
        item.update(type="text", position=position, text=entity.plain_text(),
                    height=float(entity.dxf.get("char_height", 0)), rotation=float(entity.get_rotation()),
                    approximate=entity.dxf.get("attachment_point", 1) != 7)  # 7: bottom-left
        heights = [position[2]]
    elif kind == "DIMENSION":
        # only the linear and the aligned kinds are read: the points of the two extension lines and the
        # point the dimension line passes through (the 10, 13 and 14 points of the file, in the world system)
        dimtype = int(entity.dxf.get("dimtype", 0)) & 7
        if dimtype not in (0, 1):
            return {"type": "unsupported", "layer": layer, "name": "DIMENSION:kind"}
        start, end, through = (tuple(entity.dxf.get(n)) for n in ("defpoint2", "defpoint3", "defpoint"))
        item.update(type="dimension", points=[start, end], through=through, rotated=dimtype == 0,
                    angle=float(entity.dxf.get("angle", 0)))
        heights = [start[2], end[2], through[2]]
    elif kind == "ELLIPSE":
        item.pop("extrusion", None)
        item.update(type="path", points=_flatten(entity, distance))
        heights = [p[2] for p in item["points"]]
    else:
        return {"type": "unsupported", "layer": layer, "name": kind}
    item["has_z"] = any(abs(z) > 1e-9 for z in heights)
    return item


def _walk(entities, inherited: str | None, depth: int, distance: float, out: list):
    for entity in entities:
        if len(out) >= MAX_ENTITIES:
            raise DxfError("too_many_entities")
        layer = entity.dxf.get("layer", "0")
        # entities on layer 0 inside a block belong to the layer of the block reference
        if layer == "0" and inherited is not None:
            layer = inherited
        if entity.dxftype() == "INSERT":
            if depth >= MAX_BLOCK_DEPTH or entity.mcount > 1:
                name = "INSERT:array" if entity.mcount > 1 else "INSERT:too_deep"
                out.append({"type": "unsupported", "layer": layer, "name": name})
                continue
            # counted so that blocks containing only other blocks cannot expand without limit
            out.append({"type": "unsupported", "layer": layer, "name": "INSERT:expanded"})
            _walk(entity.virtual_entities(), layer, depth + 1, distance, out)
            continue
        try:
            out.append(_primitive(entity, layer, distance))
        except Exception as error:  # one damaged entity must not stop the import
            code = error.code if isinstance(error, DxfError) else "unreadable"
            out.append({"type": "unsupported", "layer": layer,
                        "name": f"{entity.dxftype()}:{code}"})


def read_dxf(data: bytes, unit: str) -> tuple[list, list]:
    """(layers, primitives) of the model space, in file units."""
    if data.startswith(b"AutoCAD Binary DXF"):
        raise DxfError("binary_dxf_not_supported")
    try:
        doc, _ = recover.read(io.BytesIO(data))
        layers = [{"name": x.dxf.name, "color": _color(x), "visible": not x.is_off(),
                   "locked": x.is_locked()} for x in doc.layers]
        primitives: list = []
        _walk(doc.modelspace(), None, 0, FLATTEN_MM / UNIT_MM[unit], primitives)
    except DxfError:
        raise
    except Exception as error:  # the parser raises many kinds of errors on hostile input
        raise DxfError("invalid_dxf") from error
    # block references that were expanded are bookkeeping, not lost content
    return layers, [p for p in primitives if p.get("name") != "INSERT:expanded"]
