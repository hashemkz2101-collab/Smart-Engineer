# Geometry and model

## Model schema v7

`{schemaVersion: 7, units: "mm", site: {boundary, northAngleDeg}, levels, elements, layers, drawings, axes, openings}`

- `levels`: `{id, name, elevationMm, hidden, locked}`; `hidden` and `locked` are the saved level view (not shown or printed / not editable), not building data.
- `openings`: doors and windows `{id, type, wallId, locked, offsetMm, widthMm, heightMm, sillMm, hinge, swing}`; `offsetMm` is measured from the start of the host wall.

- `elements`: walls only (`start`, `end`, `thicknessMm`, `heightMm`, `levelId`, `approval`).
- `drawings`: `line`, `polyline`, `curve` (Catmull-Rom), `circle`, `arc` (counter-clockwise,
  degrees in [0, 360)).
- Limits live in `packages/building-model/src/model.ts`; read them there.
- Unknown data stays `null`; never guess missing values.

## Coordinates and tolerance

Origin is the project origin, millimetres, range ±10 km. Coordinates are rounded to 1 mm;
intersection tolerance is about 1.5 mm. A user coordinate system and georeferencing do not exist.

## Known limits (check the handoff)

Self-intersection is checked only for the site boundary. No trim or offset on curves. Fillet and
chamfer work between lines or adjacent polyline edges. Filleting a closed polyline opens it
(found by audit; fix with a test).

## Toward BIM

Model objects (wall, opening, slab, space) own parameters; drawn geometry is derived or linked by
id. Quantities and IFC export come from objects, not from loose lines. Openings, slabs, spaces
and materials must be designed before takeoff or IFC can be correct.
