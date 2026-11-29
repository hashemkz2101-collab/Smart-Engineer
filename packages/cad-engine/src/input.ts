import type { Point } from "@smart-engineer/building-model";
import { roundPoint } from "./primitives.js";

/** Persian and Arabic digits and separators to ASCII. */
export function normaliseNumberText(text: string): string {
  return text
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/٫/g, ".")
    .replace(/[،٬;]/g, ",")
    .replace(/\s+/g, "");
}

const NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)$/;
const num = (s: string | undefined) => (s !== undefined && NUMBER.test(s) ? Number(s) : null);

/** A length typed in metres, returned in millimetres. */
export function parseLength(text: string): number | null {
  const value = num(normaliseNumberText(text));
  return value === null || value <= 0 ? null : Math.round(value * 1000);
}

/**
 * Coordinates typed in metres:
 *   "x,y" absolute, "@dx,dy" relative, "@length<degrees" polar (counter-clockwise from +x).
 * Relative forms need a base point.
 */
export function parseCoordinate(text: string, base: Point | null): Point | null {
  let s = normaliseNumberText(text);
  const relative = s.startsWith("@");
  if (relative) {
    if (!base) return null;
    s = s.slice(1);
  }
  const origin = relative ? base! : { x: 0, y: 0 };
  const polar = s.split("<");
  if (polar.length === 2) {
    const length = num(polar[0]), angle = num(polar[1]);
    if (!relative || length === null || angle === null) return null;
    const rad = (angle * Math.PI) / 180;
    return roundPoint({ x: origin.x + length * 1000 * Math.cos(rad), y: origin.y + length * 1000 * Math.sin(rad) });
  }
  const parts = s.split(",");
  if (parts.length !== 2) return null;
  const x = num(parts[0]), y = num(parts[1]);
  if (x === null || y === null) return null;
  return roundPoint({ x: origin.x + x * 1000, y: origin.y + y * 1000 });
}
