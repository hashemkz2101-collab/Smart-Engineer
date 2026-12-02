import type { BuildingModel, Drawing, Point } from "@smart-engineer/building-model";
import {
  angleOf, dimensionLine, distance, distanceToPrimitive, normaliseDeg, polar, primitives, roundPoint, sampleCurve,
  sweepDeg,
} from "./primitives.js";
import type { Bounds } from "./view.js";

export function ringSegments(ring: Point[]): [Point, Point][] {
  return ring.map((p, i) => [p, ring[(i + 1) % ring.length]!]);
}

/** Average glyph width relative to the text height; the real width depends on the font. */
export const TEXT_WIDTH_FACTOR = 0.6;

/** Distance to the estimated box of a text (0 inside), so the text can be clicked where it is drawn. */
function distanceToText(p: Point, d: Extract<Drawing, { type: "text" }>): number {
  const rad = (d.rotationDeg * Math.PI) / 180;
  const dx = p.x - d.position.x, dy = p.y - d.position.y;
  const x = dx * Math.cos(rad) + dy * Math.sin(rad); // into the text's own frame
  const y = -dx * Math.sin(rad) + dy * Math.cos(rad);
  const width = [...d.text].length * TEXT_WIDTH_FACTOR * d.heightMm;
  return Math.hypot(Math.max(-x, 0, x - width), Math.max(-y, 0, y - d.heightMm));
}

export const distanceToDrawing = (p: Point, d: Drawing) =>
  d.type === "text" ? distanceToText(p, d)
    : Math.min(...primitives(d).map((q) => distanceToPrimitive(p, q)));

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

function extentPoints(d: Drawing): Point[] {
  switch (d.type) {
    case "line": return [d.start, d.end];
    case "polyline": return d.points;
    case "curve": return sampleCurve(d.points, d.closed);
    case "text": return [d.position];
    case "dimension": { const l = dimensionLine(d); return [d.start, d.end, l.a, l.b]; }
    case "circle": return [{ x: d.center.x - d.radiusMm, y: d.center.y - d.radiusMm },
      { x: d.center.x + d.radiusMm, y: d.center.y + d.radiusMm }];
    case "arc": {
      const sweep = sweepDeg(d.startDeg, d.endDeg);
      const angles = [d.startDeg, d.endDeg,
        ...[0, 90, 180, 270].filter((a) => sweepDeg(d.startDeg, a) <= sweep)];
      return angles.map((a) => polar(d.center, d.radiusMm, a));
    }
  }
}

export function boundsOf(drawings: Drawing[], extra: Point[] = []): Bounds | null {
  const points = [...extra, ...drawings.flatMap(extentPoints)];
  if (points.length === 0) return null;
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const p of points) {
    b.minX = Math.min(b.minX, p.x); b.minY = Math.min(b.minY, p.y);
    b.maxX = Math.max(b.maxX, p.x); b.maxY = Math.max(b.maxY, p.y);
  }
  return b;
}

export function drawingLength(d: Drawing): number {
  return primitives(d).reduce((sum, p) =>
    sum + (p.kind === "segment" ? distance(p.a, p.b) : (Math.PI * p.r * p.sweep) / 180), 0);
}

export type Transform =
  | { kind: "translate"; dx: number; dy: number }
  | { kind: "rotate"; about: Point; deg: number } // counter-clockwise
  | { kind: "scale"; about: Point; factor: number }
  | { kind: "mirror"; axis: "x" | "y"; at: number }; // axis "x": vertical line x = at

export function transformPoint(t: Transform): (p: Point) => Point {
  if (t.kind === "translate") return (p) => roundPoint({ x: p.x + t.dx, y: p.y + t.dy });
  if (t.kind === "mirror") {
    return t.axis === "x"
      ? (p) => roundPoint({ x: 2 * t.at - p.x, y: p.y })
      : (p) => roundPoint({ x: p.x, y: 2 * t.at - p.y });
  }
  const { x, y } = t.about;
  if (t.kind === "scale") {
    return (p) => roundPoint({ x: x + (p.x - x) * t.factor, y: y + (p.y - y) * t.factor });
  }
  const deg = normaliseDeg(t.deg);
  // quarter turns are exact
  const quarter = deg % 90 === 0 ? deg / 90 : null;
  const cos = quarter === null ? Math.cos((deg * Math.PI) / 180) : [1, 0, -1, 0][quarter]!;
  const sin = quarter === null ? Math.sin((deg * Math.PI) / 180) : [0, 1, 0, -1][quarter]!;
  return (p) => roundPoint({
    x: x + (p.x - x) * cos - (p.y - y) * sin,
    y: y + (p.x - x) * sin + (p.y - y) * cos,
  });
}

export function transformDrawing(d: Drawing, t: Transform): Drawing {
  const f = transformPoint(t);
  switch (d.type) {
    case "line": return { ...d, start: f(d.start), end: f(d.end) };
    case "polyline":
    case "curve": return { ...d, points: d.points.map(f) };
    case "text": {
      // mirroring moves the anchor only; the text stays readable
      const rotationDeg = t.kind === "rotate" ? normaliseDeg(d.rotationDeg + t.deg) : d.rotationDeg;
      const heightMm = t.kind === "scale" ? Math.max(1, Math.round(d.heightMm * Math.abs(t.factor))) : d.heightMm;
      return { ...d, position: f(d.position), rotationDeg, heightMm };
    }
    case "dimension": {
      // the offset follows the left side of start -> end: mirroring flips it, scaling scales it
      const offsetMm = t.kind === "mirror" ? -d.offsetMm
        : t.kind === "scale" ? Math.round(d.offsetMm * Math.abs(t.factor)) : d.offsetMm;
      return { ...d, start: f(d.start), end: f(d.end), offsetMm };
    }
    case "circle":
    case "arc": {
      const radiusMm = t.kind === "scale" ? Math.round(d.radiusMm * Math.abs(t.factor)) : d.radiusMm;
      if (d.type === "circle") return { ...d, center: f(d.center), radiusMm };
      let { startDeg, endDeg } = d;
      if (t.kind === "rotate") {
        startDeg = normaliseDeg(startDeg + t.deg);
        endDeg = normaliseDeg(endDeg + t.deg);
      } else if (t.kind === "mirror") {
        // mirroring reverses the direction, so the ends swap
        const half = t.axis === "x" ? 180 : 0;
        [startDeg, endDeg] = [normaliseDeg(half - d.endDeg), normaliseDeg(half - d.startDeg)];
      } else if (t.kind === "scale" && t.factor < 0) {
        startDeg = normaliseDeg(startDeg + 180);
        endDeg = normaliseDeg(endDeg + 180);
      }
      return { ...d, center: f(d.center), radiusMm, startDeg, endDeg };
    }
  }
}

export { angleOf };
