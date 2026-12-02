/**
 * Trim, extend, offset, fillet and chamfer. Each returns a "replace" or "add" command.
 * Results are rounded to whole millimetres, so tangencies are exact to about 1 mm.
 */
import type { ArcDrawing, BuildingModel, Drawing, Point, PolylineDrawing } from "@smart-engineer/building-model";
import { CadError, type Command } from "./commands.js";
import { isVisible } from "./geometry.js";
import {
  DEG, along, angleOf, chain, distance, distanceToPrimitive, intersect, lineCircle, lineLine,
  normaliseDeg, polar, primitives, roundPoint, samePoint, sweepDeg, type Primitive, type Round,
} from "./primitives.js";

const EPS = 1.5; // mm: cuts closer than this to an end are ignored

function find(m: BuildingModel, id: string): Drawing {
  const d = m.drawings.find((x) => x.id === id);
  if (!d) throw new CadError("unknown_drawing");
  return d;
}

/** Every visible edge except the target, plus the site boundary. */
function edges(m: BuildingModel, except: string): Primitive[] {
  const own = m.drawings.filter((d) => d.id !== except && isVisible(m, d)).flatMap(primitives);
  return m.site.boundary ? [...own, ...chain(m.site.boundary, true)] : own;
}

const common = (d: Drawing) => ({ layerId: d.layerId, levelId: d.levelId, locked: false });

function clean(points: Point[]): Point[] {
  return points.map(roundPoint).filter((p, i, all) => i === 0 || !samePoint(p, all[i - 1]!));
}

/** Open pieces of a line or polyline; the first keeps the original id. */
function pieces(d: Drawing, lists: Point[][], newId: () => string): Drawing[] {
  return lists.map(clean).filter((p) => p.length >= 2).map((points, i): Drawing => {
    const base = { ...common(d), id: i === 0 ? d.id : newId() };
    return d.type === "line"
      ? { ...base, type: "line", start: points[0]!, end: points[points.length - 1]! }
      : { ...base, type: "polyline", points, closed: false };
  });
}

/** Removes the part of the target around the clicked point, up to the neighbouring intersections. */
export function trim(m: BuildingModel, id: string, click: Point, newId: () => string): Command {
  const d = find(m, id);
  if (d.type === "curve" || d.type === "text" || d.type === "dimension") throw new CadError("unsupported_object");
  const others = edges(m, id);
  if (d.type === "circle" || d.type === "arc") {
    const own = primitives(d)[0] as Round;
    const cuts = others.flatMap((e) => intersect(own, e)).map((p) => along(own, p));
    const margin = EPS / own.r / DEG;
    const unique = [...cuts].sort((a, b) => a - b)
      .filter((a, i, all) => i === 0 || a - all[i - 1]! > margin);
    const at = along(own, click);
    const arc = (from: number, to: number, key: string): ArcDrawing => ({
      ...common(d), id: key, type: "arc", center: d.center, radiusMm: d.radiusMm,
      startDeg: normaliseDeg(own.start + from), endDeg: normaliseDeg(own.start + to),
    });
    if (d.type === "circle") {
      if (unique.length > 1 && 360 - unique[unique.length - 1]! + unique[0]! <= margin) unique.pop();
      if (unique.length < 2) throw new CadError("no_intersection");
      const next = unique.find((a) => a > at) ?? unique[0]!;
      const previous = [...unique].reverse().find((a) => a <= at) ?? unique[unique.length - 1]!;
      return { type: "replace", remove: [id], add: [arc(next, previous, id)] };
    }
    const inner = unique.filter((a) => a > margin && a < own.sweep - margin);
    if (!inner.length) throw new CadError("no_intersection");
    const low = [...inner].reverse().find((a) => a <= at) ?? 0;
    const high = inner.find((a) => a > at) ?? own.sweep;
    const kept: [number, number][] = [];
    if (low > 0) kept.push([0, low]);
    if (high < own.sweep) kept.push([high, own.sweep]);
    return { type: "replace", remove: [id], add: kept.map(([a, b], i) => arc(a, b, i === 0 ? id : newId())) };
  }

  const points = d.type === "line" ? [d.start, d.end] : d.points;
  const closed = d.type === "polyline" && d.closed;
  const own = chain(points, closed);
  const lengths = own.map((s) => distance(s.a, s.b));
  const starts = lengths.map((_, i) => lengths.slice(0, i).reduce((a, b) => a + b, 0));
  const total = starts[starts.length - 1]! + lengths[lengths.length - 1]!;
  // position of a point measured along the path
  const station = (i: number, p: Point) => {
    const s = own[i]!;
    const t = ((p.x - s.a.x) * (s.b.x - s.a.x) + (p.y - s.a.y) * (s.b.y - s.a.y)) / (lengths[i]! ** 2);
    return starts[i]! + Math.max(0, Math.min(1, t)) * lengths[i]!;
  };
  const at = (s: number): Point => {
    let i = starts.length - 1;
    while (i > 0 && starts[i]! > s) i--;
    const g = own[i]!, t = (s - starts[i]!) / lengths[i]!;
    return { x: g.a.x + t * (g.b.x - g.a.x), y: g.a.y + t * (g.b.y - g.a.y) };
  };
  const cuts = own.flatMap((s, i) => others.flatMap((e) => intersect(s, e)).map((p) => station(i, p)))
    .sort((a, b) => a - b).filter((c, i, all) => i === 0 || c - all[i - 1]! > EPS);
  let nearest = 0;
  own.forEach((s, i) => { if (distanceToPrimitive(click, s) < distanceToPrimitive(click, own[nearest]!)) nearest = i; });
  const clicked = station(nearest, click);
  /** the path between two stations, keeping the vertices in between */
  const slice = (from: number, to: number): Point[] =>
    [at(from), ...points.filter((_, i) => i < starts.length && starts[i]! > from + EPS && starts[i]! < to - EPS),
      ...(!closed && to >= total ? [points[points.length - 1]!] : [at(to)])];

  if (closed) {
    if (cuts.length > 1 && total - cuts[cuts.length - 1]! + cuts[0]! <= EPS) cuts.pop();
    if (cuts.length < 2) throw new CadError("no_intersection");
    const high = cuts.find((c) => c > clicked) ?? cuts[0]!;
    const low = [...cuts].reverse().find((c) => c <= clicked) ?? cuts[cuts.length - 1]!;
    // keep the way from "high" around to "low"
    const vertices = [...starts.map((s, i) => [s, points[i]!] as const),
      ...starts.map((s, i) => [s + total, points[i]!] as const)];
    const end = low > high ? low : low + total;
    const kept = [at(high), ...vertices.filter(([s]) => s > high + EPS && s < end - EPS).map(([, p]) => p), at(low)];
    return { type: "replace", remove: [id], add: pieces(d, [kept], newId) };
  }
  const inner = cuts.filter((c) => c > EPS && c < total - EPS);
  if (!inner.length) throw new CadError("no_intersection");
  const low = [...inner].reverse().find((c) => c <= clicked) ?? 0;
  const high = inner.find((c) => c > clicked) ?? total;
  const kept: Point[][] = [];
  if (low > 0) kept.push(slice(0, low));
  if (high < total) kept.push(slice(high, total));
  return { type: "replace", remove: [id], add: pieces(d, kept, newId) };
}

/** Lengthens the end nearest to the click until it meets another edge. */
export function extend(m: BuildingModel, id: string, click: Point): Command {
  const d = find(m, id);
  const others = edges(m, id);
  const replace = (next: Drawing): Command => ({ type: "replace", remove: [id], add: [next] });
  if (d.type === "arc") {
    const own = primitives(d)[0] as Round;
    const full: Round = { ...own, sweep: 360 };
    const atEnd = distance(click, polar(d.center, d.radiusMm, d.endDeg)) <=
      distance(click, polar(d.center, d.radiusMm, d.startDeg));
    const margin = EPS / own.r / DEG;
    // degrees travelled beyond the chosen end
    const beyond = others.flatMap((e) => intersect(full, e)).map((p) => along(own, p))
      .filter((a) => a > own.sweep + margin && a < 360 - margin)
      .map((a) => (atEnd ? a - own.sweep : 360 - a));
    if (!beyond.length) throw new CadError("no_intersection");
    const step = Math.min(...beyond);
    return replace(atEnd ? { ...d, endDeg: normaliseDeg(d.endDeg + step) }
      : { ...d, startDeg: normaliseDeg(d.startDeg - step) });
  }
  if (d.type !== "line" && !(d.type === "polyline" && !d.closed)) throw new CadError("unsupported_object");
  const points = d.type === "line" ? [d.start, d.end] : d.points;
  const atEnd = distance(click, points[points.length - 1]!) <= distance(click, points[0]!);
  const tip = atEnd ? points[points.length - 1]! : points[0]!;
  const prior = atEnd ? points[points.length - 2]! : points[1]!;
  const length = distance(prior, tip);
  const reach = (p: Primitive): number[] => {
    if (p.kind === "round") {
      return lineCircle(prior, tip, p.c, p.r, EPS)
        .filter((t) => distanceToPrimitive({ x: prior.x + t * (tip.x - prior.x), y: prior.y + t * (tip.y - prior.y) }, p) <= EPS);
    }
    const hit = lineLine(prior, tip, p.a, p.b);
    const slack = EPS / distance(p.a, p.b);
    return hit && hit.u >= -slack && hit.u <= 1 + slack ? [hit.t] : [];
  };
  const found = others.flatMap(reach).filter((t) => (t - 1) * length > EPS);
  if (!found.length) throw new CadError("no_intersection");
  const t = Math.min(...found);
  const target = roundPoint({ x: prior.x + t * (tip.x - prior.x), y: prior.y + t * (tip.y - prior.y) });
  if (d.type === "line") return replace(atEnd ? { ...d, end: target } : { ...d, start: target });
  return replace({ ...d, points: points.map((p, i) => (i === (atEnd ? points.length - 1 : 0) ? target : p)) });
}

/** A parallel copy at the given distance, on the side of the clicked point. */
export function offset(m: BuildingModel, id: string, distanceMm: number, side: Point, newId: () => string): Command {
  const d = find(m, id);
  if (!(distanceMm > 0)) throw new CadError("invalid_distance");
  const add = (next: Drawing): Command => ({ type: "add", drawings: [next] });
  const base = { ...common(d), id: newId() };
  if (d.type === "circle" || d.type === "arc") {
    const outward = distance(side, d.center) > d.radiusMm;
    const radiusMm = Math.round(d.radiusMm + (outward ? distanceMm : -distanceMm));
    if (radiusMm <= 0) throw new CadError("offset_too_large");
    return add({ ...d, ...base, radiusMm });
  }
  if (d.type === "curve" || d.type === "text" || d.type === "dimension") throw new CadError("unsupported_object");
  const points = d.type === "line" ? [d.start, d.end] : d.points;
  const closed = d.type === "polyline" && d.closed;
  const own = chain(points, closed);
  let nearest = own[0]!;
  for (const s of own) if (distanceToPrimitive(side, s) < distanceToPrimitive(side, nearest)) nearest = s;
  const turn = (nearest.b.x - nearest.a.x) * (side.y - nearest.a.y) - (nearest.b.y - nearest.a.y) * (side.x - nearest.a.x);
  if (turn === 0) throw new CadError("pick_a_side");
  const sign = Math.sign(turn); // +1: to the left of the direction of travel
  const moved = own.map((s) => {
    const len = distance(s.a, s.b);
    const nx = (-(s.b.y - s.a.y) / len) * sign * distanceMm, ny = ((s.b.x - s.a.x) / len) * sign * distanceMm;
    return { a: { x: s.a.x + nx, y: s.a.y + ny }, b: { x: s.b.x + nx, y: s.b.y + ny } };
  });
  const join = (i: number, j: number) => lineLine(moved[i]!.a, moved[i]!.b, moved[j]!.a, moved[j]!.b)?.point ?? moved[j]!.a;
  const n = moved.length;
  const result = clean(closed
    ? moved.map((_, i) => join((i - 1 + n) % n, i))
    : [moved[0]!.a, ...moved.slice(1).map((_, i) => join(i, i + 1)), moved[n - 1]!.b]);
  // refuse results whose edges flipped or cross each other
  const out = chain(result, closed);
  const flipped = out.length !== own.length || out.some((s, i) =>
    (s.b.x - s.a.x) * (own[i]!.b.x - own[i]!.a.x) + (s.b.y - s.a.y) * (own[i]!.b.y - own[i]!.a.y) <= 0);
  const crossing = out.some((s, i) => out.some((o, j) =>
    j > i + 1 && !(closed && i === 0 && j === out.length - 1) && intersect(s, o, 0).length > 0));
  if (flipped || crossing) throw new CadError("offset_too_large");
  return add(d.type === "line" ? { ...base, type: "line", start: result[0]!, end: result[1]! }
    : { ...base, type: "polyline", points: result, closed });
}

export type Corner = { kind: "fillet"; radiusMm: number } | { kind: "chamfer"; first: number; second: number };

interface Side { d: Drawing; index: number; a: Point; b: Point }

function sideAt(m: BuildingModel, id: string, click: Point): Side {
  const d = find(m, id);
  if (d.type === "line") return { d, index: 0, a: d.start, b: d.end };
  if (d.type !== "polyline") throw new CadError("unsupported_object");
  const own = chain(d.points, d.closed);
  let index = 0;
  own.forEach((s, i) => { if (distanceToPrimitive(click, s) < distanceToPrimitive(click, own[index]!)) index = i; });
  return { d, index, a: own[index]!.a, b: own[index]!.b };
}

/**
 * Rounds or bevels the corner between two lines, or between two adjacent edges of one polyline.
 * The clicked points say which parts are kept.
 */
export function corner(
  m: BuildingModel, shape: Corner, firstId: string, firstClick: Point, secondId: string, secondClick: Point,
  newId: () => string,
): Command {
  const one = sideAt(m, firstId, firstClick), two = sideAt(m, secondId, secondClick);
  const samePolyline = firstId === secondId;
  if (samePolyline && (one.d.type !== "polyline" || one.index === two.index)) throw new CadError("pick_two_edges");
  if (!samePolyline && (one.d.type !== "line" || two.d.type !== "line")) throw new CadError("explode_needed");
  const hit = lineLine(one.a, one.b, two.a, two.b);
  if (!hit) throw new CadError("parallel_lines");
  const I = hit.point;
  const ray = (s: Side, click: Point) => {
    const len = distance(s.a, s.b);
    let ux = (s.b.x - s.a.x) / len, uy = (s.b.y - s.a.y) / len;
    if ((click.x - I.x) * ux + (click.y - I.y) * uy < 0) { ux = -ux; uy = -uy; }
    const reach = (p: Point) => (p.x - I.x) * ux + (p.y - I.y) * uy;
    const far = reach(s.a) >= reach(s.b) ? s.a : s.b;
    return { ux, uy, far, length: reach(far) };
  };
  const u = ray(one, firstClick), v = ray(two, secondClick);
  const theta = Math.acos(Math.max(-1, Math.min(1, u.ux * v.ux + u.uy * v.uy)));
  const radius = shape.kind === "fillet" ? shape.radiusMm : 0;
  const t1 = shape.kind === "fillet" ? radius / Math.tan(theta / 2) : shape.first;
  const t2 = shape.kind === "fillet" ? t1 : shape.second;
  if (!(t1 >= 0 && t2 >= 0)) throw new CadError("invalid_distance");
  if (t1 > u.length - 0.5 || t2 > v.length - 0.5) throw new CadError("corner_too_large");
  const p1 = roundPoint({ x: I.x + u.ux * t1, y: I.y + u.uy * t1 });
  const p2 = roundPoint({ x: I.x + v.ux * t2, y: I.y + v.uy * t2 });

  const between: Drawing[] = [];
  if (shape.kind === "fillet" && radius > 0) {
    const bx = u.ux + v.ux, by = u.uy + v.uy, bl = Math.hypot(bx, by);
    const reach = radius / Math.sin(theta / 2);
    const center = roundPoint({ x: I.x + (bx / bl) * reach, y: I.y + (by / bl) * reach });
    let startDeg = angleOf(center, p1), endDeg = angleOf(center, p2);
    if (sweepDeg(startDeg, endDeg) > 180) [startDeg, endDeg] = [endDeg, startDeg];
    between.push({ ...common(one.d), id: newId(), type: "arc", center, radiusMm: Math.round(radius), startDeg, endDeg });
  }

  if (!samePolyline) {
    const shorten = (s: Side, far: Point, to: Point): Drawing => {
      const keepStart = samePoint(far, s.a);
      return { ...(s.d as Drawing & { type: "line" }), start: keepStart ? far : to, end: keepStart ? to : far };
    };
    if (shape.kind === "chamfer" && !samePoint(p1, p2)) {
      between.push({ ...common(one.d), id: newId(), type: "line", start: p1, end: p2 });
    }
    return { type: "replace", remove: [firstId, secondId],
      add: [shorten(one, u.far, p1), shorten(two, v.far, p2), ...between] };
  }

  const poly = one.d as PolylineDrawing;
  const n = poly.points.length, count = poly.closed ? n : n - 1;
  const forward = (one.index + 1) % count === two.index && (poly.closed || two.index === one.index + 1);
  const backward = (two.index + 1) % count === one.index && (poly.closed || one.index === two.index + 1);
  if (!forward && !backward) throw new CadError("edges_not_adjacent");
  // "before" is the edge that runs into the corner, "after" the one leaving it
  const vertex = forward ? two.index : one.index;
  const [before, after] = forward ? [p1, p2] : [p2, p1];
  const head = poly.points.slice(0, vertex), tail = poly.points.slice(vertex + 1);
  if (shape.kind === "chamfer" || radius === 0) {
    const corners = samePoint(before, after) ? [before] : [before, after];
    return { type: "replace", remove: [firstId], add: [{ ...poly, points: clean([...head, ...corners, ...tail]) }] };
  }
  const parts = poly.closed ? [[after, ...tail, ...head, before]] : [[...head, before], [after, ...tail]];
  return { type: "replace", remove: [firstId], add: [...pieces(poly, parts, newId), ...between] };
}
