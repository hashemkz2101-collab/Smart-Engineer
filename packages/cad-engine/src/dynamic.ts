/** AutoCAD-like dynamic input: typed values constrain the point under the cursor. */
import type { Point } from "@smart-engineer/building-model";
import { normaliseNumberText } from "./input.js";
import { angleOf, distance, normaliseDeg, polar, roundPoint, sweepDeg } from "./primitives.js";
import { drawingBase, toolClick, type ToolContext, type ToolName, type ToolResult, POINT_TOOLS } from "./tools.js";

/** Lengths in metres, angles in degrees, factor without unit. */
export type Field = "x" | "y" | "length" | "angle" | "width" | "height" | "radius" | "diameter" | "sweep" | "factor" | "offset";
export type Values = Partial<Record<Field, string>>;

export function fieldsFor(tool: ToolName, points: Point[]): Field[] {
  if (!POINT_TOOLS.includes(tool)) return [];
  if (points.length === 0) return ["x", "y"];
  switch (tool) {
    case "rectangle": return ["width", "height"];
    case "circle": return ["radius", "diameter"];
    case "arcCenter": return points.length === 1 ? ["radius", "angle"] : ["sweep"];
    case "rotate": return ["angle"];
    case "scale": return ["factor"];
    case "dimension": return points.length === 1 ? ["length", "angle"] : ["offset"];
    default: return ["length", "angle"];
  }
}

/** What each field currently reads under the cursor. */
export function liveValues(tool: ToolName, points: Point[], cursor: Point): Partial<Record<Field, number>> {
  const base = points[0];
  const last = points[points.length - 1];
  if (!base || !last) return { x: cursor.x / 1000, y: cursor.y / 1000 };
  const from = ["rectangle", "circle", "arcCenter", "rotate", "scale"].includes(tool) ? base : last;
  const length = distance(from, cursor) / 1000;
  const angle = angleOf(from, cursor);
  const reference = points[1];
  // signed distance of the cursor from the measured line; positive on the left of start -> end
  const side = tool === "dimension" && reference && distance(base, reference) > 0
    ? ((reference.x - base.x) * (cursor.y - base.y) - (reference.y - base.y) * (cursor.x - base.x))
      / distance(base, reference) / 1000 : 0;
  return {
    offset: side,
    length, angle: tool === "rotate" && reference ? sweepDeg(angleOf(base, reference), angle) : angle,
    width: Math.abs(cursor.x - base.x) / 1000, height: Math.abs(cursor.y - base.y) / 1000,
    radius: length, diameter: 2 * length,
    sweep: reference ? sweepDeg(angleOf(base, reference), angle) : 0,
    factor: reference ? distance(base, cursor) / distance(base, reference) : 1,
  };
}

/**
 * Applies a click (or Enter) at the cursor with the typed values.
 * Returns null when a typed value is not usable.
 */
export function applyInput(
  tool: ToolName, points: Point[], cursor: Point, values: Values, ctx: ToolContext,
): ToolResult | null {
  const typed: Partial<Record<Field, number>> = {};
  for (const field of fieldsFor(tool, points)) {
    const text = normaliseNumberText(values[field] ?? "");
    if (text === "") continue;
    if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(text)) return null;
    typed[field] = Number(text);
  }
  const click = (p: Point) => toolClick(tool, points, roundPoint(p), ctx);
  if (Object.keys(typed).length === 0) return click(cursor);
  const base = points[0];
  const last = points[points.length - 1];
  if (!base || !last) {
    return click({ x: typed.x === undefined ? cursor.x : typed.x * 1000,
      y: typed.y === undefined ? cursor.y : typed.y * 1000 });
  }
  const positive = (v: number | undefined) => v === undefined || v > 0;
  if (tool === "dimension" && points.length === 2) { // typed distance of the dimension line, minus = right side
    const offsetMm = Math.round(typed.offset! * 1000);
    return { points: [], command: { type: "add", drawings: [{ ...drawingBase(ctx), type: "dimension",
      start: base, end: points[1]!, offsetMm }] } };
  }
  switch (tool) {
    case "rectangle": {
      // the cursor chooses the direction; a typed minus sign forces the negative side
      const side = (v: number | undefined, from: number, to: number) =>
        v === undefined ? to : from + (v < 0 ? v * 1000 : (to < from ? -v : v) * 1000);
      if (typed.width === 0 || typed.height === 0) return null;
      return click({ x: side(typed.width, base.x, cursor.x), y: side(typed.height, base.y, cursor.y) });
    }
    case "circle": {
      if (!positive(typed.radius) || !positive(typed.diameter)) return null;
      const radius = typed.radius ?? typed.diameter! / 2;
      return click({ x: base.x + radius * 1000, y: base.y });
    }
    case "rotate":
      return { points: [], command: { type: "transform", ids: ctx.selection,
        transform: { kind: "rotate", about: base, deg: typed.angle! } } };
    case "scale":
      if (!positive(typed.factor)) return null;
      return { points: [], command: { type: "transform", ids: ctx.selection,
        transform: { kind: "scale", about: base, factor: typed.factor! } } };
    case "arcCenter": {
      if (points.length === 1) {
        if (!positive(typed.radius)) return null;
        return click(polar(base, typed.radius === undefined ? distance(base, cursor) : typed.radius * 1000,
          typed.angle ?? angleOf(base, cursor)));
      }
      const sweep = typed.sweep!;
      if (sweep === 0 || Math.abs(sweep) >= 360) return null;
      const from = angleOf(base, points[1]!), to = normaliseDeg(from + sweep);
      // a negative sweep runs clockwise
      const [startDeg, endDeg] = sweep > 0 ? [from, to] : [to, from];
      return { points: [], command: { type: "add", drawings: [{ ...drawingBase(ctx), type: "arc", center: base,
        radiusMm: Math.round(distance(base, points[1]!)), startDeg, endDeg }] } };
    }
    default: {
      if (!positive(typed.length)) return null;
      const length = typed.length === undefined ? distance(last, cursor) : typed.length * 1000;
      return click(polar(last, length, typed.angle ?? angleOf(last, cursor)));
    }
  }
}
