import type { BuildingModel, Opening, Point, Wall } from "@smart-engineer/building-model";
import { distance } from "./primitives.js";

export interface OpeningSize { widthMm: number; heightMm: number; sillMm: number }
/** Default sizes (millimetres) of the door and window tools. */
export const DEFAULT_OPENING: Record<"door" | "window", OpeningSize> = {
  door: { widthMm: 900, heightMm: 2100, sillMm: 0 },
  window: { widthMm: 1200, heightMm: 1200, sillMm: 900 },
};

const unit = (w: Wall): Point => {
  const length = distance(w.start, w.end);
  return { x: (w.end.x - w.start.x) / length, y: (w.end.y - w.start.y) / length };
};
const leftOf = (d: Point): Point => ({ x: -d.y, y: d.x });
const at = (w: Wall, d: Point, along: number, side = 0, n = leftOf(d)): Point =>
  ({ x: w.start.x + d.x * along + n.x * side, y: w.start.y + d.y * along + n.y * side });

/**
 * The opening a click at `p` on `wall` makes: centred on the click, moved inside the wall when the
 * click is near an end, on the side of the wall the click is on. The hinge is at the start of the opening.
 * The result is not checked; addOpening says whether it fits.
 */
export function openingOnWall(wall: Wall, p: Point, type: "door" | "window", size: OpeningSize, id: string): Opening {
  const d = unit(wall), length = distance(wall.start, wall.end);
  const along = (p.x - wall.start.x) * d.x + (p.y - wall.start.y) * d.y;
  const side = (p.x - wall.start.x) * -d.y + (p.y - wall.start.y) * d.x;
  const offsetMm = Math.round(Math.max(0, Math.min(length - size.widthMm, along - size.widthMm / 2)));
  return { id, type, wallId: wall.id, locked: false, offsetMm, ...size, hinge: "start", swing: side >= 0 ? "left" : "right" };
}

/**
 * The door or window under the point: inside the gap it leaves in the wall, or within the tolerance of it.
 * One the point is in beats one that is only close; among equals the later opening wins.
 */
export function pickOpening(m: BuildingModel, p: Point, toleranceMm: number): Opening | null {
  let inside: Opening | null = null, near: Opening | null = null;
  for (const o of m.openings) {
    const wall = m.elements.find((w) => w.id === o.wallId);
    if (!wall || (wall.start.x === wall.end.x && wall.start.y === wall.end.y)) continue;
    const d = unit(wall), n = leftOf(d);
    const along = (p.x - wall.start.x) * d.x + (p.y - wall.start.y) * d.y;
    const side = Math.abs((p.x - wall.start.x) * n.x + (p.y - wall.start.y) * n.y);
    const within = (tol: number) => along >= o.offsetMm - tol && along <= o.offsetMm + o.widthMm + tol
      && side <= wall.thicknessMm / 2 + tol;
    if (within(0)) inside = o;
    else if (within(toleranceMm)) near = o;
  }
  return inside ?? near;
}

/** The gap of the opening in the wall as a rectangle: its two faces and its two ends. */
export function openingRect(wall: Wall, o: Opening): Point[] {
  const d = unit(wall), half = wall.thicknessMm / 2, a0 = o.offsetMm, a1 = o.offsetMm + o.widthMm;
  return [at(wall, d, a0, -half), at(wall, d, a1, -half), at(wall, d, a1, half), at(wall, d, a0, half)];
}

/** The middle of the opening, on the centre line of its wall. */
export function openingCentre(wall: Wall, o: Opening): Point {
  return at(wall, unit(wall), o.offsetMm + o.widthMm / 2);
}

/**
 * The offset an opening gets when it is dragged so that its middle is at the point: its middle follows the
 * point along the wall, and it stops at the ends of the wall and at its neighbours on the same wall
 * (it does not jump over them). If there is no room to move it stays where it is.
 */
export function movedOffset(m: BuildingModel, o: Opening, p: Point): number {
  const wall = m.elements.find((w) => w.id === o.wallId);
  if (!wall || (wall.start.x === wall.end.x && wall.start.y === wall.end.y)) return o.offsetMm;
  const d = unit(wall);
  const along = (p.x - wall.start.x) * d.x + (p.y - wall.start.y) * d.y;
  let low = 0, high = distance(wall.start, wall.end) - o.widthMm;
  for (const other of m.openings) {
    if (other.id === o.id || other.wallId !== o.wallId) continue;
    if (other.offsetMm < o.offsetMm) low = Math.max(low, other.offsetMm + other.widthMm);
    else high = Math.min(high, other.offsetMm - o.widthMm);
  }
  if (high < low) return o.offsetMm;
  return Math.max(low, Math.min(high, Math.round(along - o.widthMm / 2)));
}

export interface OpeningSymbol {
  segments: [Point, Point][];
  /** counter-clockwise arcs: centre, radius, start angle and sweep in degrees */
  arcs: { c: Point; r: number; start: number; sweep: number }[];
}

/**
 * The plan symbol of an opening in model coordinates. A window: the two faces and the centre line across
 * the opening. A door: the leaf, open at 90 degrees from its hinge on the face of the swing side, and the
 * arc its free end draws.
 */
export function openingSymbol(wall: Wall, o: Opening): OpeningSymbol {
  const d = unit(wall), n = leftOf(d), half = wall.thicknessMm / 2;
  const a0 = o.offsetMm, a1 = o.offsetMm + o.widthMm;
  if (o.type === "window") {
    return { segments: [half, 0, -half].map((s) => [at(wall, d, a0, s, n), at(wall, d, a1, s, n)] as [Point, Point]), arcs: [] };
  }
  const sign = o.swing === "left" ? 1 : -1;
  const hingeAlong = o.hinge === "start" ? a0 : a1;
  const hinge = at(wall, d, hingeAlong, sign * half, n);
  const tip = { x: hinge.x + n.x * sign * o.widthMm, y: hinge.y + n.y * sign * o.widthMm };
  const closed = o.hinge === "start" ? d : { x: -d.x, y: -d.y }, open = { x: n.x * sign, y: n.y * sign };
  const norm = (deg: number) => ((deg % 360) + 360) % 360;
  const angle = (v: Point) => norm((Math.atan2(v.y, v.x) * 180) / Math.PI);
  const ccw = closed.x * open.y - closed.y * open.x > 0;
  return { segments: [[hinge, tip]], arcs: [{ c: hinge, r: o.widthMm, start: angle(ccw ? closed : open), sweep: 90 }] };
}

/** Clips a convex ring to the half-plane where f(p) >= bound (keep "ge") or <= bound (keep "le"). */
function clip(ring: Point[], f: (p: Point) => number, bound: number, keep: "ge" | "le"): Point[] {
  const sign = keep === "ge" ? 1 : -1;
  const g = (p: Point) => sign * (f(p) - bound);
  const out: Point[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
    const ga = g(a), gb = g(b);
    if (ga >= 0) out.push(a);
    if ((ga > 0 && gb < 0) || (ga < 0 && gb > 0)) {
      const t = ga / (ga - gb);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return out;
}

/** Below this length along the wall (millimetres) a solid piece between two openings is dropped. */
const MIN_PIECE_MM = 0.01;

/**
 * The solid parts of a wall outline between its openings, each a ring in the corner order of the
 * outline. The first and last piece keep the (mitred or cut back) ends of the outline.
 */
export function wallPieces(wall: Wall, outline: Point[], openings: Opening[]): Point[][] {
  const mine = openings.filter((o) => o.wallId === wall.id).sort((a, b) => a.offsetMm - b.offsetMm);
  if (mine.length === 0) return [outline];
  const d = unit(wall);
  const along = (p: Point) => (p.x - wall.start.x) * d.x + (p.y - wall.start.y) * d.y;
  const spans: [number, number][] = [];
  let from = -Infinity;
  for (const o of mine) { spans.push([from, o.offsetMm]); from = o.offsetMm + o.widthMm; }
  spans.push([from, Infinity]);
  const out: Point[][] = [];
  for (const [lo, hi] of spans) {
    if (hi - lo < MIN_PIECE_MM) continue;
    let ring = outline;
    if (lo !== -Infinity) ring = clip(ring, along, lo, "ge");
    if (hi !== Infinity && ring.length) ring = clip(ring, along, hi, "le");
    if (ring.length >= 3) out.push(ring);
  }
  return out;
}
