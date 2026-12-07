import type { BuildingModel, Opening, Point, Wall } from "@smart-engineer/building-model";
import { wallPieces } from "./openings.js";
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

/** The wall under the point: inside its outline or within the tolerance of it; inside wins, then the later wall. */
export function pickWall(m: BuildingModel, p: Point, toleranceMm: number): Wall | null {
  const outlines = wallOutlines(m.elements);
  let inside: Wall | null = null, near: Wall | null = null;
  for (const w of m.elements) {
    const ring = outlines.get(w.id)!;
    const d = distanceToRing(p, ring);
    if (d === 0 || insidePolygon(p, ring)) inside = w; // on the outline counts as in it
    else if (d <= toleranceMm) near = w;
  }
  return inside ?? near; // a wall the point is in beats one that is only close
}

const EDGE_EPS = 1e-9;
/** Pieces of an outline edge shorter than this (millimetres) are dropped. */
const MIN_PIECE_MM = 0.01;
/** How far beside an edge a piece is tested to see whether the other side is covered by a wall. */
const SIDE_MM = 0.5;

function boxOf(ring: Point[]) {
  const xs = ring.map((p) => p.x), ys = ring.map((p) => p.y);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

/** Parameters (0..1) along a -> b where the segment c -> d touches it, including a collinear overlap's ends. */
function touchParams(a: Point, b: Point, c: Point, d: Point): number[] {
  const r = { x: b.x - a.x, y: b.y - a.y }, s = { x: d.x - c.x, y: d.y - c.y };
  const len2 = r.x * r.x + r.y * r.y;
  const den = cross(r, s);
  if (Math.abs(den) > 1e-9 * Math.sqrt(len2 * (s.x * s.x + s.y * s.y))) {
    const ca = { x: c.x - a.x, y: c.y - a.y };
    const t = cross(ca, s) / den, u = cross(ca, r) / den;
    return t >= -EDGE_EPS && t <= 1 + EDGE_EPS && u >= -EDGE_EPS && u <= 1 + EDGE_EPS ? [Math.min(1, Math.max(0, t))] : [];
  }
  // parallel: the ends of the other segment that lie on this one split it
  const out: number[] = [];
  for (const p of [c, d]) {
    const v = { x: p.x - a.x, y: p.y - a.y };
    if (Math.abs(cross(r, v)) / Math.sqrt(len2) <= 1e-6) out.push((v.x * r.x + v.y * r.y) / len2);
  }
  return out.filter((t) => t > EDGE_EPS && t < 1 - EDGE_EPS);
}

/**
 * The outer boundary of the walls of each level, as line pieces: every edge of a wall outline is cut
 * where other outlines cross or touch it, and a piece stays only when the other side of it is not
 * covered by another wall. Walls that cross, meet in a T or in a cross therefore show no inner lines.
 * A wall with doors or windows is taken as the solid pieces between them, so its edges stop at the jambs.
 */
export function wallEdges(walls: Wall[], outlines: Map<string, Point[]> = wallOutlines(walls), openings: Opening[] = []): [Point, Point][] {
  const out: [Point, Point][] = [];
  const levels = new Map<string, Point[][]>();
  for (const w of walls) {
    if (w.start.x === w.end.x && w.start.y === w.end.y) continue;
    levels.set(w.levelId, [...(levels.get(w.levelId) ?? []), ...wallPieces(w, outlines.get(w.id)!, openings)]);
  }
  for (const rings of levels.values()) {
    const boxes = rings.map(boxOf);
    const near = (i: number, j: number) => i !== j && boxes[i]!.minX <= boxes[j]!.maxX + 1 && boxes[j]!.minX <= boxes[i]!.maxX + 1
      && boxes[i]!.minY <= boxes[j]!.maxY + 1 && boxes[j]!.minY <= boxes[i]!.maxY + 1;
    rings.forEach((ring, i) => {
      const others = rings.filter((_, j) => near(i, j));
      const centre = { x: ring.reduce((s, p) => s + p.x, 0) / ring.length, y: ring.reduce((s, p) => s + p.y, 0) / ring.length };
      for (let k = 0; k < ring.length; k++) {
        const a = ring[k]!, b = ring[(k + 1) % ring.length]!;
        const length = distance(a, b);
        if (length < MIN_PIECE_MM) continue;
        const ts = [0, 1];
        for (const other of others) {
          for (let m = 0; m < other.length; m++) ts.push(...touchParams(a, b, other[m]!, other[(m + 1) % other.length]!));
        }
        ts.sort((x, y) => x - y);
        const normal = left(unit(a, b));
        for (let n = 1; n < ts.length; n++) {
          if ((ts[n]! - ts[n - 1]!) * length < MIN_PIECE_MM) continue;
          const p = step(a, unit(a, b), ts[n - 1]! * length), q = step(a, unit(a, b), ts[n]! * length);
          const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
          const away = (mid.x - centre.x) * normal.x + (mid.y - centre.y) * normal.y >= 0 ? 1 : -1;
          const beside = step(mid, normal, away * SIDE_MM);
          if (!others.some((o) => insidePolygon(beside, o))) out.push([p, q]);
        }
      }
    });
  }
  return out;
}
