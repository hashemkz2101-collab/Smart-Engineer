/** Integer millimetre geometry. Must stay behaviourally identical to the Python module. */
export const MAX_COORD_MM = 10_000_000; // 10 km from the project origin
export const MAX_VERTICES = 1000;

export interface Point { x: number; y: number }

export class GeometryError extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.name = "GeometryError"; this.code = code; }
}

export function isValidPoint(p: Point): boolean {
  return [p.x, p.y].every((v) => Number.isInteger(v) && Math.abs(v) <= MAX_COORD_MM);
}

function cross(o: Point, a: Point, b: Point): bigint {
  return BigInt(a.x - o.x) * BigInt(b.y - o.y) - BigInt(a.y - o.y) * BigInt(b.x - o.x);
}

function onSegment(a: Point, b: Point, p: Point): boolean {
  return cross(a, b, p) === 0n &&
    Math.min(a.x, b.x) <= p.x && p.x <= Math.max(a.x, b.x) &&
    Math.min(a.y, b.y) <= p.y && p.y <= Math.max(a.y, b.y);
}

function segmentsTouch(a: Point, b: Point, c: Point, d: Point): boolean {
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
  if (((d1 > 0n && d2 < 0n) || (d1 < 0n && d2 > 0n)) &&
      ((d3 > 0n && d4 < 0n) || (d3 < 0n && d4 > 0n))) return true;
  return onSegment(c, d, a) || onSegment(c, d, b) || onSegment(a, b, c) || onSegment(a, b, d);
}

/** Twice the signed area in mm² (exact). Positive for counter-clockwise rings. */
function twiceSignedArea(ring: Point[]): bigint {
  let sum = 0n;
  for (let i = 1; i < ring.length - 1; i++) sum += cross(ring[0]!, ring[i]!, ring[i + 1]!);
  return sum;
}

/** Throws GeometryError unless the ring (without a repeated closing point) is a simple polygon. */
export function validatePolygon(ring: Point[]): void {
  const n = ring.length;
  if (n < 3) throw new GeometryError("too_few_points");
  if (n > MAX_VERTICES) throw new GeometryError("too_many_points");
  if (!ring.every(isValidPoint)) throw new GeometryError("invalid_coordinate");
  if (new Set(ring.map((p) => `${p.x},${p.y}`)).size !== n) throw new GeometryError("duplicate_point");
  for (let i = 0; i < n; i++) {
    const a = ring[i]!, b = ring[(i + 1) % n]!, c = ring[(i + 2) % n]!;
    // adjacent edges must not fold back onto each other
    if (onSegment(a, b, c) || onSegment(b, c, a)) throw new GeometryError("self_intersection");
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // adjacent through the closing vertex
      if (segmentsTouch(a, b, ring[j]!, ring[(j + 1) % n]!)) throw new GeometryError("self_intersection");
    }
  }
  if (twiceSignedArea(ring) === 0n) throw new GeometryError("zero_area");
}

export function polygonTwiceAreaMm2(ring: Point[]): bigint {
  validatePolygon(ring);
  const a = twiceSignedArea(ring);
  return a < 0n ? -a : a;
}

export function polygonPerimeterMm(ring: Point[]): number {
  validatePolygon(ring);
  return ring.reduce((s, p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    return s + Math.hypot(q.x - p.x, q.y - p.y);
  }, 0);
}
