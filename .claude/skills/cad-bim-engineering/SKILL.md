---
name: cad-bim-engineering
description: "CAD and BIM: 2D/3D geometry, layers, dimensions, coordinates, DXF, DWG, IFC, PDF, Excel, Word, import/export. Use for drawing tools, geometry, building model or file formats."
---

# CAD and BIM engineering

## What exists (verify before relying)

2D lines, polylines, rectangles, circles, arcs, curves, text, aligned dimensions, structural axes
and site boundary; layers; move, copy, rotate, scale, mirror, offset, trim, extend, fillet,
chamfer; edit after drawing (text, dimension offset, radius); snap; undo/redo; DXF export and
import in the editor. Walls and levels are defined in the model without UI. No 3D, blocks, DWG,
IFC or PDF. The handoff file lists what is verified; if this list and the code differ, the code wins.

## Non-negotiable

- Integer millimetres in the model; convert only at boundaries and state the unit.
- Geometry results come from code with tests, never from a language model's estimate.
- Uploading a file is never a precondition for designing inside the application.
- Import is lossy until proven otherwise: report every skipped or approximated entity.
- Each format is handled by a library made for it; never parse binary formats by hand.
- TypeScript and Python geometry must agree on shared golden cases.

## Procedure

1. Decide whether the change affects the model (then also use software-architecture).
2. Write cases first: normal, degenerate, collinear, tangent, very large, locked layer.
3. Implement pure functions in `repo:packages/cad-engine`; mirror validation in Python if stored.
4. For a file format: add a round-trip test and open the result in an independent viewer.
5. State tolerances and what was not verified.

References: [geometry and model](references/geometry-and-model.md),
[file formats](references/file-formats.md) (read before any import or export work).
