import type { Drawing, Point } from "@smart-engineer/building-model";
import type { Command } from "./commands.js";
import { angleOf, circumcircle, distance, roundPoint, samePoint, sweepDeg } from "./primitives.js";

export type ToolName =
  | "select" | "pan" | "line" | "polyline" | "rectangle" | "circle" | "arc" | "arcCenter" | "curve" | "site"
  | "move" | "copy" | "rotate" | "scale"
  | "offset" | "trim" | "extend" | "fillet" | "chamfer";

/** Tools that pick points; the others pick objects. */
export const POINT_TOOLS: ToolName[] =
  ["line", "polyline", "rectangle", "circle", "arc", "arcCenter", "curve", "site", "move", "copy", "rotate", "scale"];
export const SELECTION_TOOLS: ToolName[] = ["move", "copy", "rotate", "scale"];
export const MULTI_POINT_TOOLS: ToolName[] = ["polyline", "curve", "site"];

export interface ToolContext { layerId: string; selection: string[]; newId: () => string }
export interface ToolResult { points: Point[]; command: Command | null }

export const drawingBase = (ctx: ToolContext) =>
  ({ id: ctx.newId(), layerId: ctx.layerId, levelId: null, locked: false });

export function rectanglePoints(a: Point, b: Point): Point[] {
  return [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];
}

/** Handles one picked point. `points` are the points picked so far. */
export function toolClick(tool: ToolName, points: Point[], p: Point, ctx: ToolContext): ToolResult {
  const first = points[0];
  const last = points[points.length - 1];
  const idle: ToolResult = { points, command: null };
  if (!POINT_TOOLS.includes(tool)) return idle;
  if (last && samePoint(last, p)) return idle; // a double click must not create zero-length geometry
  const next: ToolResult = { points: [...points, p], command: null };
  if (MULTI_POINT_TOOLS.includes(tool)) {
    // clicking the first point again closes the shape
    if (first && points.length >= 3 && samePoint(first, p)) return finish(tool, points, ctx, true);
    return next;
  }
  if (!first) return next;
  const done = (command: Command, keep: Point[] = []): ToolResult => ({ points: keep, command });
  const add = (drawing: Drawing, keep?: Point[]) => done({ type: "add", drawings: [drawing] }, keep);
  switch (tool) {
    case "line": // chained: the end becomes the next start
      return add({ ...drawingBase(ctx), type: "line", start: first, end: p }, [p]);
    case "rectangle":
      if (first.x === p.x || first.y === p.y) return idle;
      return add({ ...drawingBase(ctx), type: "polyline", points: rectanglePoints(first, p), closed: true });
    case "circle": {
      const radiusMm = Math.round(distance(first, p));
      if (radiusMm <= 0) return idle;
      return add({ ...drawingBase(ctx), type: "circle", center: first, radiusMm });
    }
    case "arc": { // start, a point on the arc, end
      if (points.length < 2) return next;
      const [a, b] = [first, points[1]!];
      const round = circumcircle(a, b, p);
      if (!round) return idle;
      const center = roundPoint(round.center);
      const ccw = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) > 0;
      const [from, to] = ccw ? [a, p] : [p, a];
      return add({ ...drawingBase(ctx), type: "arc", center, radiusMm: Math.round(round.radius),
        startDeg: angleOf(center, from), endDeg: angleOf(center, to) });
    }
    case "arcCenter": { // centre, start, end (counter-clockwise)
      if (points.length < 2) return next;
      const startDeg = angleOf(first, points[1]!), endDeg = angleOf(first, p);
      if (sweepDeg(startDeg, endDeg) === 0) return idle;
      return add({ ...drawingBase(ctx), type: "arc", center: first,
        radiusMm: Math.round(distance(first, points[1]!)), startDeg, endDeg });
    }
    case "move":
    case "copy": {
      const transform = { kind: "translate" as const, dx: p.x - first.x, dy: p.y - first.y };
      return done(tool === "move"
        ? { type: "transform", ids: ctx.selection, transform }
        : { type: "copy", ids: ctx.selection, newIds: ctx.selection.map(() => ctx.newId()), transform });
    }
    case "rotate": // base, reference point, new direction
      if (points.length < 2) return next;
      return done({ type: "transform", ids: ctx.selection,
        transform: { kind: "rotate", about: first, deg: angleOf(first, p) - angleOf(first, points[1]!) } });
    case "scale": { // base, reference point, new distance
      if (points.length < 2) return next;
      const factor = distance(first, p) / distance(first, points[1]!);
      if (!(factor > 0)) return idle;
      return done({ type: "transform", ids: ctx.selection, transform: { kind: "scale", about: first, factor } });
    }
    default:
      return idle;
  }
}

/** Ends a multi-point tool (Enter, or clicking the first point). */
export function finish(tool: ToolName, points: Point[], ctx: ToolContext, closed = false): ToolResult {
  if (tool === "site" && points.length >= 3) {
    return { points: [], command: { type: "setSite", boundary: points } };
  }
  if ((tool === "polyline" || tool === "curve") && points.length >= 2) {
    const drawing: Drawing = { ...drawingBase(ctx), type: tool, points, closed: closed && points.length >= 3 };
    return { points: [], command: { type: "add", drawings: [drawing] } };
  }
  return { points: [], command: null };
}
