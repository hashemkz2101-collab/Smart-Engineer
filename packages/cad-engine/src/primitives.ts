import type { DimensionDrawing, Drawing, Point, Wall } from "@smart-engineer/building-model";

/** Pure analytic geometry in millimetres (floating point). */
export const DEG = Math.PI / 180;
export const CURVE_SAMPLES = 24;

export const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
export const samePoint = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
/** Rounds to whole millimetres and never yields -0. */
export const roundPoint = (p: Point): Point => ({ x: Math.round(p.x) || 0, y: Math.round(p.y) || 0 });

/** Angle in [0, 360), rounded to a millionth of a degree. */
export function normaliseDeg(value: number): number {
  const a = Math.round((((value % 360) + 360) % 360) * 1e6) / 1e6;
  return a >= 360 ? 0 : a || 0;
}
export const angleOf = (from: Point, to: Point) => normaliseDeg(Math.atan2(to.y - from.y, to.x - from.x) / DEG);
/** Counter-clockwise angle from start to end, in [0, 360). */
export const sweepDeg = (start: number, end: number) => normaliseDeg(end - start);

export function polar(from: Point, length: number, deg: number): Point {
  return { x: from.x + length * Math.cos(deg * DEG), y: from.y + length * Math.sin(deg * DEG) };
}

export interface Segment { kind: "segment"; a: Point; b: Point }
export interface Round { kind: "round"; c: Point; r: number; start: number; sweep: number } // sweep 360: circle
export type Primitive = Segment | Round;

export interface Bezier { from: Point; c1: Point; c2: Point; to: Point }

export function curveBeziers(points: Point[], closed: boolean): Bezier[] {
  const n = points.length;
  const at = (i: number) => points[closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))]!;
  const out: Bezier[] = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    out.push({
      from: p1,
      c1: { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 },
      c2: { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 },
      to: p2,
    });
  }
  return out;
}

export function sampleCurve(points: Point[], closed: boolean): Point[] {
  const out: Point[] = points.length ? [points[0]!] : [];
  for (const b of curveBeziers(points, closed)) {
    for (let i = 1; i <= CURVE_SAMPLES; i++) {
      const t = i / CURVE_SAMPLES, u = 1 - t;
      const mix = (k: "x" | "y") =>
        u * u * u * b.from[k] + 3 * u * u * t * b.c1[k] + 3 * u * t * t * b.c2[k] + t * t * t * b.to[k];
      out.push({ x: mix("x"), y: mix("y") });
    }
  }
  return out;
}

export function chain(points: Point[], closed: boolean): Segment[] {
  const out: Segment[] = [];
  for (let i = 1; i < points.length; i++) out.push({ kind: "segment", a: points[i - 1]!, b: points[i]! });
  if (closed && points.length > 2) out.push({ kind: "segment", a: points[points.length - 1]!, b: points[0]! });
  return out;
}

/** Where an aligned dimension is drawn: the dimension line, its length and its unit direction. */
export function dimensionLine(d: DimensionDrawing): { a: Point; b: Point; lengthMm: number; ux: number; uy: number } {
  const lengthMm = distance(d.start, d.end);
  const ux = (d.end.x - d.start.x) / lengthMm, uy = (d.end.y - d.start.y) / lengthMm;
  // the left of the direction start -> end is (-uy, ux)
  const shift = (p: Point): Point => roundPoint({ x: p.x - uy * d.offsetMm, y: p.y + ux * d.offsetMm });
  return { a: shift(d.start), b: shift(d.end), lengthMm, ux, uy };
}

/** The four corners of a wall seen from above: the centre line widened by half the thickness on each side. */
export function wallOutline(w: Wall): Point[] {
  const length = distance(w.start, w.end);
  const nx = (-(w.end.y - w.start.y) / length) * (w.thicknessMm / 2);
  const ny = ((w.end.x - w.start.x) / length) * (w.thicknessMm / 2);
  return [
    { x: w.start.x + nx, y: w.start.y + ny }, { x: w.end.x + nx, y: w.end.y + ny },
    { x: w.end.x - nx, y: w.end.y - ny }, { x: w.start.x - nx, y: w.start.y - ny },
  ];
}

export function primitives(d: Drawing): Primitive[] {
  switch (d.type) {
    // picking and measuring use the anchor of a text and the dimension line of a dimension
    case "text": return [{ kind: "segment", a: d.position, b: d.position }];
    case "dimension": { const l = dimensionLine(d); return [{ kind: "segment", a: l.a, b: l.b }]; }
    case "line": return [{ kind: "segment", a: d.start, b: d.end }];
    case "polyline": return chain(d.points, d.closed);
    case "curve": return chain(sampleCurve(d.points, d.closed), false);
    case "circle": return [{ kind: "round", c: d.center, r: d.radiusMm, start: 0, sweep: 360 }];
    case "arc": return [{ kind: "round", c: d.center, r: d.radiusMm, start: d.startDeg, sweep: sweepDeg(d.startDeg, d.endDeg) }];
  }
}

/** Position of an angle along a round primitive: degrees after its start. */
export const along = (p: Round, point: Point) => sweepDeg(p.start, angleOf(p.c, point));

export function onRound(p: Round, point: Point, tolerance: number): boolean {
  if (p.sweep >= 360) return true;
  const margin = tolerance / p.r / DEG;
  const a = along(p, point);
  return a <= p.sweep + margin || a >= 360 - margin;
}

export function distanceToPrimitive(point: Point, p: Primitive): number {
  if (p.kind === "segment") {
    const dx = p.b.x - p.a.x, dy = p.b.y - p.a.y, len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - p.a.x) * dx + (point.y - p.a.y) * dy) / len2));
    return distance(point, { x: p.a.x + t * dx, y: p.a.y + t * dy });
  }
  if (onRound(p, point, 0)) return Math.abs(distance(point, p.c) - p.r);
  return Math.min(distance(point, polar(p.c, p.r, p.start)), distance(point, polar(p.c, p.r, p.start + p.sweep)));
}

/** Parameters t (a at 0, b at 1) where the infinite line through a segment meets a circle. */
export function lineCircle(a: Point, b: Point, c: Point, r: number, tolerance: number): number[] {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
  if (len === 0) return [];
  const foot = ((c.x - a.x) * dx + (c.y - a.y) * dy) / (len * len);
  const gap = distance(c, { x: a.x + foot * dx, y: a.y + foot * dy });
  if (gap > r + tolerance) return [];
  const half = Math.sqrt(Math.max(0, r * r - gap * gap)) / len;
  return half * len <= tolerance ? [foot] : [foot - half, foot + half];
}

/** Intersection of two infinite lines, or null when parallel. */
export function lineLine(a: Point, b: Point, c: Point, d: Point): { t: number; u: number; point: Point } | null {
  const rx = b.x - a.x, ry = b.y - a.y, sx = d.x - c.x, sy = d.y - c.y;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) <= 1e-9 * Math.hypot(rx, ry) * Math.hypot(sx, sy)) return null;
  const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / den;
  const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / den;
  return { t, u, point: { x: a.x + t * rx, y: a.y + t * ry } };
}

function circleCircle(a: Round, b: Round, tolerance: number): Point[] {
  const d = distance(a.c, b.c);
  if (d === 0 || d > a.r + b.r + tolerance || d < Math.abs(a.r - b.r) - tolerance) return [];
  const x = (a.r * a.r - b.r * b.r + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, a.r * a.r - x * x));
  const m = { x: a.c.x + (x * (b.c.x - a.c.x)) / d, y: a.c.y + (x * (b.c.y - a.c.y)) / d };
  const ox = (-(b.c.y - a.c.y) * h) / d, oy = ((b.c.x - a.c.x) * h) / d;
  const first = { x: m.x + ox, y: m.y + oy };
  return h <= tolerance ? [first] : [first, { x: m.x - ox, y: m.y - oy }];
}

/** Points where two bounded primitives meet, within the tolerance. */
export function intersect(p: Primitive, q: Primitive, tolerance = 1.5): Point[] {
  if (p.kind === "segment" && q.kind === "segment") {
    const hit = lineLine(p.a, p.b, q.a, q.b);
    if (!hit) return [];
    const inside = (t: number, s: Segment) => {
      const m = tolerance / distance(s.a, s.b);
      return t >= -m && t <= 1 + m;
    };
    return inside(hit.t, p) && inside(hit.u, q) ? [hit.point] : [];
  }
  if (p.kind === "round" && q.kind === "round") {
    return circleCircle(p, q, tolerance).filter((x) => onRound(p, x, tolerance) && onRound(q, x, tolerance));
  }
  const s = (p.kind === "segment" ? p : q) as Segment;
  const o = (p.kind === "round" ? p : q) as Round;
  const margin = tolerance / distance(s.a, s.b);
  return lineCircle(s.a, s.b, o.c, o.r, tolerance)
    .filter((t) => t >= -margin && t <= 1 + margin)
    .map((t) => ({ x: s.a.x + t * (s.b.x - s.a.x), y: s.a.y + t * (s.b.y - s.a.y) }))
    .filter((x) => onRound(o, x, tolerance));
}

/** Circle through three points; null when they are on one line. */
export function circumcircle(a: Point, b: Point, c: Point): { center: Point; radius: number } | null {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  const size = Math.max(distance(a, b), distance(b, c), distance(a, c));
  if (Math.abs(d) <= 1e-9 * size * size) return null;
  const sq = (p: Point) => p.x * p.x + p.y * p.y;
  const center = {
    x: (sq(a) * (b.y - c.y) + sq(b) * (c.y - a.y) + sq(c) * (a.y - b.y)) / d,
    y: (sq(a) * (c.x - b.x) + sq(b) * (a.x - c.x) + sq(c) * (b.x - a.x)) / d,
  };
  return { center, radius: distance(center, a) };
}
