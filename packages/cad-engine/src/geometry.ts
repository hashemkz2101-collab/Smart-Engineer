import type { BuildingModel, Drawing, Point } from "@smart-engineer/building-model";
import type { Bounds } from "./view.js";

export const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
export const samePoint = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
/** Rounds to whole millimetres and never yields -0. */
export const roundPoint = (p: Point): Point => ({ x: Math.round(p.x) || 0, y: Math.round(p.y) || 0 });

export function segments(d: Drawing): [Point, Point][] {
  if (d.type === "circle") return [];
  if (d.type === "line") return [[d.start, d.end]];
  const out: [Point, Point][] = [];
  for (let i = 1; i < d.points.length; i++) out.push([d.points[i - 1]!, d.points[i]!]);
  if (d.closed && d.points.length > 2) out.push([d.points[d.points.length - 1]!, d.points[0]!]);
  return out;
}

export function ringSegments(ring: Point[]): [Point, Point][] {
  return ring.map((p, i) => [p, ring[(i + 1) % ring.length]!]);
}

export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return distance(p, { x: a.x + t * dx, y: a.y + t * dy });
}

export function distanceToDrawing(p: Point, d: Drawing): number {
  if (d.type === "circle") return Math.abs(distance(p, d.center) - d.radiusMm);
  return Math.min(...segments(d).map(([a, b]) => distanceToSegment(p, a, b)));
}

export function isVisible(m: BuildingModel, d: Drawing): boolean {
  return m.layers.some((l) => l.id === d.layerId && l.visible);
}

/** Nearest visible drawing within the tolerance; later drawings win ties (drawn on top). */
export function pick(m: BuildingModel, p: Point, toleranceMm: number): Drawing | null {
  let best: Drawing | null = null, bestDistance = toleranceMm;
  for (const d of m.drawings) {
    if (!isVisible(m, d)) continue;
    const value = distanceToDrawing(p, d);
    if (value <= bestDistance) { best = d; bestDistance = value; }
  }
  return best;
}

export function boundsOf(drawings: Drawing[], extra: Point[] = []): Bounds | null {
  const points = [...extra];
  for (const d of drawings) {
    if (d.type === "circle") {
      points.push({ x: d.center.x - d.radiusMm, y: d.center.y - d.radiusMm },
        { x: d.center.x + d.radiusMm, y: d.center.y + d.radiusMm });
    } else if (d.type === "line") points.push(d.start, d.end);
    else points.push(...d.points);
  }
  if (points.length === 0) return null;
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const p of points) {
    b.minX = Math.min(b.minX, p.x); b.minY = Math.min(b.minY, p.y);
    b.maxX = Math.max(b.maxX, p.x); b.maxY = Math.max(b.maxY, p.y);
  }
  return b;
}

export function mapPoints(d: Drawing, f: (p: Point) => Point): Drawing {
  if (d.type === "circle") return { ...d, center: f(d.center) };
  if (d.type === "line") return { ...d, start: f(d.start), end: f(d.end) };
  return { ...d, points: d.points.map(f) };
}
