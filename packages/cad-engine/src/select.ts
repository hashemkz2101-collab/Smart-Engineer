import type { BuildingModel, Drawing, Point } from "@smart-engineer/building-model";
import { boundsOf, isVisible } from "./geometry.js";
import { intersect, primitives, roundPoint, type Primitive } from "./primitives.js";

/** The points of a drawing that can be dragged; the index is what `DrawingEdit.point` refers to. */
export function gripsOf(d: Drawing): Point[] {
  switch (d.type) {
    case "line": case "dimension": return [d.start, d.end];
    case "polyline": case "curve": return d.points;
    case "text": return [d.position];
    default: return [];
  }
}

/** A copy of the drawing with one grip moved (to whole millimetres). */
export function moveGrip(d: Drawing, index: number, to: Point): Drawing | null {
  const target = roundPoint(to);
  if (!Number.isInteger(index) || index < 0 || index >= gripsOf(d).length) return null;
  switch (d.type) {
    case "line": case "dimension": return index === 0 ? { ...d, start: target } : { ...d, end: target };
    case "polyline": case "curve": return { ...d, points: d.points.map((p, i) => (i === index ? target : p)) };
    case "text": return { ...d, position: target };
    default: return null;
  }
}

/**
 * Window selection. Dragging left to right selects what lies completely inside the box (window);
 * right to left also selects whatever the box crosses (crossing), as in common CAD programs.
 */
export function selectInBox(m: BuildingModel, from: Point, to: Point): string[] {
  const box = { minX: Math.min(from.x, to.x), maxX: Math.max(from.x, to.x),
    minY: Math.min(from.y, to.y), maxY: Math.max(from.y, to.y) };
  if (box.minX === box.maxX || box.minY === box.maxY) return [];
  const crossing = to.x < from.x;
  const inside = (p: Point) => p.x >= box.minX && p.x <= box.maxX && p.y >= box.minY && p.y <= box.maxY;
  const corners: Point[] = [{ x: box.minX, y: box.minY }, { x: box.maxX, y: box.minY },
    { x: box.maxX, y: box.maxY }, { x: box.minX, y: box.maxY }];
  const edges: Primitive[] = corners.map((a, i) => ({ kind: "segment", a, b: corners[(i + 1) % 4]! }));
  return m.drawings.filter((d) => {
    if (!isVisible(m, d)) return false;
    const b = boundsOf([d]);
    if (!b) return false;
    if (inside({ x: b.minX, y: b.minY }) && inside({ x: b.maxX, y: b.maxY })) return true;
    if (!crossing) return false;
    if (b.maxX < box.minX || b.minX > box.maxX || b.maxY < box.minY || b.minY > box.maxY) return false;
    const parts = primitives(d);
    return parts.some((p) => (p.kind === "segment" ? inside(p.a) || inside(p.b) : false)
      || edges.some((e) => intersect(p, e, 0).length > 0));
  }).map((d) => d.id);
}
