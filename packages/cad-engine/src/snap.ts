import type { BuildingModel, Point } from "@smart-engineer/building-model";
import { distance, isVisible, ringSegments, roundPoint, segments } from "./geometry.js";

export type SnapKind = "endpoint" | "midpoint" | "center" | "quadrant" | "grid" | "free";
export interface Snap { point: Point; kind: SnapKind }
export interface SnapOptions {
  toleranceMm: number;
  objects: boolean;
  gridMm: number | null;
  /** points already clicked by the active tool, snappable too */
  extra?: Point[];
}

const PRIORITY: SnapKind[] = ["endpoint", "center", "midpoint", "quadrant"];

function candidates(m: BuildingModel, extra: Point[]): Snap[] {
  const out: Snap[] = extra.map((point) => ({ point, kind: "endpoint" }));
  const addSegments = (list: [Point, Point][]) => {
    for (const [a, b] of list) {
      out.push({ point: a, kind: "endpoint" }, { point: b, kind: "endpoint" },
        { point: roundPoint({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }), kind: "midpoint" });
    }
  };
  if (m.site.boundary) addSegments(ringSegments(m.site.boundary));
  for (const d of m.drawings) {
    if (!isVisible(m, d)) continue;
    if (d.type !== "circle") { addSegments(segments(d)); continue; }
    const { x, y } = d.center, r = d.radiusMm;
    out.push({ point: d.center, kind: "center" });
    for (const point of [{ x: x + r, y }, { x: x - r, y }, { x, y: y + r }, { x, y: y - r }]) {
      out.push({ point, kind: "quadrant" });
    }
  }
  return out;
}

/** Object snap wins over grid snap; without either the cursor is rounded to 1 mm. */
export function snap(m: BuildingModel, cursor: Point, options: SnapOptions): Snap {
  if (options.objects) {
    let best: Snap | null = null, bestDistance = Infinity;
    for (const c of candidates(m, options.extra ?? [])) {
      const value = distance(cursor, c.point);
      if (value > options.toleranceMm) continue;
      const better = value < bestDistance - 1e-9 ||
        (Math.abs(value - bestDistance) <= 1e-9 && best !== null &&
          PRIORITY.indexOf(c.kind) < PRIORITY.indexOf(best.kind));
      if (better) { best = c; bestDistance = value; }
    }
    if (best) return best;
  }
  if (options.gridMm) {
    const g = options.gridMm;
    return { point: roundPoint({ x: Math.round(cursor.x / g) * g, y: Math.round(cursor.y / g) * g }), kind: "grid" };
  }
  return { point: roundPoint(cursor), kind: "free" };
}

/** Constrains a point to be horizontal or vertical from the base point. */
export function ortho(base: Point, p: Point): Point {
  return Math.abs(p.x - base.x) >= Math.abs(p.y - base.y) ? { x: p.x, y: base.y } : { x: base.x, y: p.y };
}
