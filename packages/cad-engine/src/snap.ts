import type { BuildingModel, Point } from "@smart-engineer/building-model";
import { isVisible, ringSegments } from "./geometry.js";
import { distance, intersect, polar, primitives, roundPoint, sweepDeg } from "./primitives.js";

const MAX_INTERSECTING_AXES = 60;

export type SnapKind = "intersection" | "endpoint" | "midpoint" | "center" | "quadrant" | "grid" | "free";
export interface Snap { point: Point; kind: SnapKind }
export interface SnapOptions {
  toleranceMm: number;
  objects: boolean;
  gridMm: number | null;
  /** points already clicked by the active tool, snappable too */
  extra?: Point[];
}

const PRIORITY: SnapKind[] = ["intersection", "endpoint", "center", "midpoint", "quadrant"];

function candidates(m: BuildingModel, extra: Point[]): Snap[] {
  const out: Snap[] = extra.map((point) => ({ point, kind: "endpoint" }));
  const addSegments = (list: [Point, Point][]) => {
    for (const [a, b] of list) {
      out.push({ point: a, kind: "endpoint" }, { point: b, kind: "endpoint" },
        { point: roundPoint({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }), kind: "midpoint" });
    }
  };
  if (m.site.boundary) addSegments(ringSegments(m.site.boundary));
  addSegments(m.elements.map((w): [Point, Point] => [w.start, w.end])); // the centre lines of walls
  addSegments(m.axes.map((a): [Point, Point] => [a.start, a.end]));
  // where two axes cross; capped so a huge grid cannot slow the cursor down
  const grid = m.axes.slice(0, MAX_INTERSECTING_AXES);
  grid.forEach((a, i) => grid.slice(i + 1).forEach((b) => {
    for (const point of intersect({ kind: "segment", a: a.start, b: a.end }, { kind: "segment", a: b.start, b: b.end }, 0)) {
      out.push({ point: roundPoint(point), kind: "intersection" });
    }
  }));
  for (const d of m.drawings) {
    if (!isVisible(m, d)) continue;
    if (d.type === "line" || d.type === "polyline") {
      for (const p of primitives(d)) if (p.kind === "segment") addSegments([[p.a, p.b]]);
    } else if (d.type === "curve") {
      for (const point of d.points) out.push({ point, kind: "endpoint" });
    } else if (d.type === "text") {
      out.push({ point: d.position, kind: "endpoint" });
    } else if (d.type === "dimension") {
      out.push({ point: d.start, kind: "endpoint" }, { point: d.end, kind: "endpoint" });
    } else {
      const at = (deg: number) => roundPoint(polar(d.center, d.radiusMm, deg));
      out.push({ point: d.center, kind: "center" });
      let quadrants = [0, 90, 180, 270];
      if (d.type === "arc") {
        const sweep = sweepDeg(d.startDeg, d.endDeg);
        out.push({ point: at(d.startDeg), kind: "endpoint" }, { point: at(d.endDeg), kind: "endpoint" },
          { point: at(d.startDeg + sweep / 2), kind: "midpoint" });
        quadrants = quadrants.filter((a) => sweepDeg(d.startDeg, a) <= sweep);
      }
      for (const a of quadrants) out.push({ point: at(a), kind: "quadrant" });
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
