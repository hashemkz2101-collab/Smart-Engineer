import type { Point } from "@smart-engineer/building-model";

/** World: millimetres, y up. Screen: pixels, y down. */
export interface View { scale: number; offsetX: number; offsetY: number } // scale: px per mm
export interface Bounds { minX: number; minY: number; maxX: number; maxY: number }

export const MIN_SCALE = 1e-5;
export const MAX_SCALE = 20;
const clamp = (s: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));

export function toScreen(v: View, p: Point): Point {
  return { x: p.x * v.scale + v.offsetX, y: v.offsetY - p.y * v.scale };
}

/** Result is not rounded; snapping decides the final integer point. */
export function toWorld(v: View, s: Point): Point {
  return { x: (s.x - v.offsetX) / v.scale, y: (v.offsetY - s.y) / v.scale };
}

export function pan(v: View, dx: number, dy: number): View {
  return { ...v, offsetX: v.offsetX + dx, offsetY: v.offsetY + dy };
}

/** Zooms while keeping the world point under the screen position fixed. */
export function zoomAt(v: View, screen: Point, factor: number): View {
  const scale = clamp(v.scale * factor);
  const w = toWorld(v, screen);
  return { scale, offsetX: screen.x - w.x * scale, offsetY: screen.y + w.y * scale };
}

export function fit(bounds: Bounds | null, width: number, height: number, margin = 40): View {
  const b = bounds ?? { minX: 0, minY: 0, maxX: 20_000, maxY: 15_000 };
  const w = Math.max(b.maxX - b.minX, 1000), h = Math.max(b.maxY - b.minY, 1000);
  const scale = clamp(Math.min(Math.max(width - 2 * margin, 1) / w, Math.max(height - 2 * margin, 1) / h));
  return {
    scale,
    offsetX: width / 2 - ((b.minX + b.maxX) / 2) * scale,
    offsetY: height / 2 + ((b.minY + b.maxY) / 2) * scale,
  };
}

/** Smallest 1/2/5 x 10^n millimetre step that is at least minPx wide on screen. */
export function gridStep(scale: number, minPx = 12): number {
  const target = minPx / scale;
  for (let base = 1; ; base *= 10) {
    for (const m of [1, 2, 5]) if (base * m >= target) return base * m;
  }
}
