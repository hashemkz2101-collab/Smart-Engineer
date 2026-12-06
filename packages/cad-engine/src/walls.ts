import type { BuildingModel, Point, Wall } from "@smart-engineer/building-model";
import { distance, samePoint, wallOutline } from "./primitives.js";

/** Joints sharper than this (the sine of the angle between two walls) stay square-ended. */
const MIN_SINE = 0.1;
/** A mitre that reaches further than this many wall thicknesses from the joint is not drawn. */
const MAX_MITRE = 4;
/** An end this close to the centre line of another wall (millimetres) counts as touching it. */
const TOUCH_MM = 0.5;

const unit = (from: Point, to: Point): Point => {
  const length = distance(from, to);
  return { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
};
const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
const left = (d: Point): Point => ({ x: -d.y, y: d.x });
const step = (p: Point, d: Point, k: number): Point => ({ x: p.x + d.x * k, y: p.y + d.y * k });

/** Where the line through p1 along d1 meets the line through p2 along d2 (the lines are not parallel). */
function meet(p1: Point, d1: Point, p2: Point, d2: Point): Point {
  const t = cross({ x: p2.x - p1.x, y: p2.y - p1.y }, d2) / cross(d1, d2);
  return step(p1, d1, t);
}

/** Corner slots of wallOutline: [start+n, end+n, end-n, start-n] with n the left normal of start -> end. */
function setCorners(outline: Point[], atStart: boolean, leftCorner: Point, rightCorner: Point) {
  // "left" and "right" are seen from the joint into the wall, so at the end they are swapped sides
  if (atStart) { outline[0] = leftCorner; outline[3] = rightCorner; }
  else { outline[2] = leftCorner; outline[1] = rightCorner; }
}

/**
 * Outlines of the walls with clean corners. Two walls of one level that meet at an end are mitred;
 * a wall that ends on the centre line of another wall is cut back to that wall's face. Other walls
 * keep their square ends. The result has the same corner order as wallOutline.
 */
export function wallOutlines(walls: Wall[]): Map<string, Point[]> {
  const outlines = new Map(walls.map((w) => [w.id, wallOutline(w)]));
  const byLevel = new Map<string, Wall[]>();
  for (const w of walls) byLevel.set(w.levelId, [...(byLevel.get(w.levelId) ?? []), w]);
  for (const w of walls) {
    if (w.start.x === w.end.x && w.start.y === w.end.y) continue;
    const others = (byLevel.get(w.levelId) ?? []).filter((o) => o !== w && !(o.start.x === o.end.x && o.start.y === o.end.y));
    for (const atStart of [true, false]) {
      const joint = atStart ? w.start : w.end;
      const dA = unit(joint, atStart ? w.end : w.start); // from the joint into the wall
      const hA = w.thicknessMm / 2;
      const touching = others.filter((o) => samePoint(o.start, joint) || samePoint(o.end, joint));
      if (touching.length === 1) {
        const o = touching[0]!;
        const dB = unit(joint, samePoint(o.start, joint) ? o.end : o.start);
        if (Math.abs(cross(dA, dB)) < MIN_SINE) continue;
        const hB = o.thicknessMm / 2;
        const a = step(joint, left(dA), hA), b = step(joint, left(dA), -hA);
        const c = step(joint, left(dB), -hB), d = step(joint, left(dB), hB);
        const l = meet(a, dA, c, dB), r = meet(b, dA, d, dB);
        const reach = MAX_MITRE * Math.max(w.thicknessMm, o.thicknessMm);
        if (distance(l, joint) > reach || distance(r, joint) > reach) continue;
        setCorners(outlines.get(w.id)!, atStart, l, r);
      } else if (touching.length === 0) {
        const host = others.find((o) => {
          const u = unit(o.start, o.end), v = { x: joint.x - o.start.x, y: joint.y - o.start.y };
          const along = u.x * v.x + u.y * v.y;
          return Math.abs(cross(u, v)) <= TOUCH_MM && along > TOUCH_MM && along < distance(o.start, o.end) - TOUCH_MM;
        });
        if (!host) continue;
        const u = unit(host.start, host.end);
        if (Math.abs(cross(dA, u)) < MIN_SINE) continue;
        // the face of the host on the side the wall comes from
        const side = cross(u, dA) > 0 ? 1 : -1;
        const face = step(host.start, left(u), side * (host.thicknessMm / 2));
        const l = meet(step(joint, left(dA), hA), dA, face, u);
        const r = meet(step(joint, left(dA), -hA), dA, face, u);
        setCorners(outlines.get(w.id)!, atStart, l, r);
      }
    }
  }
  return outlines;
}

function insidePolygon(p: Point, ring: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!, b = ring[j]!;
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function distanceToRing(p: Point, ring: Point[]): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
    const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
    best = Math.min(best, distance(p, { x: a.x + t * dx, y: a.y + t * dy }));
  }
  return best;
}

/** The wall under the point: inside its outline or within the tolerance of it; the later wall wins. */
export function pickWall(m: BuildingModel, p: Point, toleranceMm: number): Wall | null {
  const outlines = wallOutlines(m.elements);
  let found: Wall | null = null;
  for (const w of m.elements) {
    const ring = outlines.get(w.id)!;
    if (insidePolygon(p, ring) || distanceToRing(p, ring) <= toleranceMm) found = w;
  }
  return found;
}
