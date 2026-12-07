import type { BuildingModel, Drawing, Point } from "@smart-engineer/building-model";
import { boundsOf, isVisible } from "./geometry.js";
import { dimensionLine, distance, polar, primitives, DEG } from "./primitives.js";
import { openingSymbol } from "./openings.js";
import { wallEdges, wallOutlines } from "./walls.js";

/** Paper sizes in millimetres, portrait (short side first). */
export const PAPER_SIZES = {
  A4: [210, 297], A3: [297, 420], A2: [420, 594], A1: [594, 841], A0: [841, 1189],
} as const;
export type PaperName = keyof typeof PAPER_SIZES;
/** The scales offered for printing, as the n of 1:n. */
export const PRINT_SCALES = [20, 50, 100, 200, 500, 1000] as const;

export const SHEET_MARGIN_MM = 10;
export const SHEET_PADDING_MM = 5;
export const TITLE_BLOCK_MM = 18;
const DIMENSION_TEXT_MM = 2.5;
const AXIS_BUBBLE_MM = 4;

export interface SheetOptions {
  paper: PaperName;
  landscape: boolean;
  /** n of 1:n, or "auto": the smallest preset scale that fits */
  scale: number | "auto";
  /** "colour": layer colours; "mono": everything black */
  colour: "colour" | "mono";
  title: string;
  dateText: string;
  /** Word shown before the scale in the title block */
  scaleLabel?: string;
}

export type SheetItem =
  | { kind: "path"; d: string; colour: string; widthMm: number; dash?: number[] }
  | { kind: "text"; x: number; y: number; text: string; sizeMm: number; rotationDeg: number; anchor: "start" | "middle" | "end"; colour: string };

export interface Sheet {
  widthMm: number;
  heightMm: number;
  scale: number;
  /** the drawing fits the sheet at this scale */
  fits: boolean;
  /** the smallest preset scale that fits this paper, or null when even the last one does not */
  requiredScale: number | null;
  /** extent of the visible drawing in millimetres of the model */
  extentMm: { width: number; height: number };
  scaleBar: { lengthM: number; lengthMm: number };
  items: SheetItem[];
}

const num = (v: number) => String(Math.round(v * 1000) / 1000 || 0);

export function paperSize(paper: PaperName, landscape: boolean): { widthMm: number; heightMm: number } {
  const [short, long] = PAPER_SIZES[paper];
  return landscape ? { widthMm: long, heightMm: short } : { widthMm: short, heightMm: long };
}

/** Things that are drawn on the sheet: visible drawings, the site boundary and the axes. */
function extentOf(m: BuildingModel) {
  const extra: Point[] = [...(m.site.boundary ?? []), ...m.axes.flatMap((a) => [a.start, a.end]),
    ...[...wallOutlines(m.elements).values()].flat()];
  return boundsOf(m.drawings.filter((d) => isVisible(m, d)), extra);
}

/** A round length of the model, in metres, whose bar is 30 to 80 mm on paper. */
export function niceBarMetres(scale: number): { lengthM: number; lengthMm: number } {
  const options = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500];
  const pick = options.find((m) => (m * 1000) / scale >= 30) ?? options[options.length - 1]!;
  return { lengthM: pick, lengthMm: (pick * 1000) / scale };
}

export function buildSheet(m: BuildingModel, o: SheetOptions): Sheet {
  const { widthMm, heightMm } = paperSize(o.paper, o.landscape);
  const areaX = SHEET_MARGIN_MM + SHEET_PADDING_MM, areaY = SHEET_MARGIN_MM + SHEET_PADDING_MM;
  const areaW = widthMm - 2 * areaX;
  const areaH = heightMm - 2 * areaY - TITLE_BLOCK_MM;

  const b = extentOf(m);
  const extentW = b ? b.maxX - b.minX : 0, extentH = b ? b.maxY - b.minY : 0;
  const fitsAt = (n: number) => extentW / n <= areaW && extentH / n <= areaH;
  const requiredScale = PRINT_SCALES.find(fitsAt) ?? null;
  const scale = o.scale === "auto" ? (requiredScale ?? PRINT_SCALES[PRINT_SCALES.length - 1]) : o.scale;
  const fits = fitsAt(scale);

  const mono = o.colour === "mono";
  const BLACK = "#000000";
  const colourOf = (d: Drawing) => (mono ? BLACK : m.layers.find((l) => l.id === d.layerId)?.color ?? BLACK);

  // paper position of a model point: the extent is centred in the drawing area, y is flipped
  const ox = areaX + (areaW - extentW / scale) / 2, oy = areaY + (areaH - extentH / scale) / 2;
  const at = (p: Point): Point => ({ x: ox + (p.x - (b?.minX ?? 0)) / scale, y: oy + ((b?.maxY ?? 0) - p.y) / scale });
  const pt = (p: Point) => `${num(p.x)} ${num(p.y)}`;

  const items: SheetItem[] = [];
  const path = (d: string, colour: string, widthMm: number, dash?: number[]) =>
    items.push({ kind: "path", d, colour, widthMm, ...(dash ? { dash } : {}) });
  const text = (x: number, y: number, s: string, sizeMm: number, colour: string,
    anchor: "start" | "middle" | "end" = "start", rotationDeg = 0) =>
    items.push({ kind: "text", x, y, text: s, sizeMm, rotationDeg, anchor, colour });

  // site boundary, under everything
  if (m.site.boundary && m.site.boundary.length > 2) {
    path(`M ${m.site.boundary.map((p) => pt(at(p))).join(" L ")} Z`, mono ? BLACK : "#7a7a7a", 0.35, [4, 2]);
  }

  // walls: their outline, as built (thickness in model millimetres)
  const wallLines = wallEdges(m.elements, undefined, m.openings);
  if (wallLines.length) path(wallLines.map(([a, b]) => `M ${pt(at(a))} L ${pt(at(b))}`).join(" "), BLACK, 0.35);

  // doors and windows: a window's three lines, a door's leaf and the arc of its swing
  for (const o of m.openings) {
    const wall = m.elements.find((w) => w.id === o.wallId);
    if (!wall || (wall.start.x === wall.end.x && wall.start.y === wall.end.y)) continue;
    const symbol = openingSymbol(wall, o);
    if (symbol.segments.length) path(symbol.segments.map(([a, b]) => `M ${pt(at(a))} L ${pt(at(b))}`).join(" "), BLACK, 0.25);
    for (const arc of symbol.arcs) {
      const r = arc.r / scale;
      path(`M ${pt(at(polar(arc.c, arc.r, arc.start)))} A ${num(r)} ${num(r)} 0 0 0 ${pt(at(polar(arc.c, arc.r, arc.start + arc.sweep)))}`, BLACK, 0.18);
    }
  }

  // axes with their bubbles
  for (const a of m.axes) {
    const pa = at(a.start), pb = at(a.end), len = distance(pa, pb);
    if (len === 0) continue;
    const colour = mono ? BLACK : "#b00020";
    path(`M ${pt(pa)} L ${pt(pb)}`, colour, 0.18, [8, 1.5, 1, 1.5]);
    const ux = (pb.x - pa.x) / len, uy = (pb.y - pa.y) / len;
    const c = { x: pa.x - ux * AXIS_BUBBLE_MM, y: pa.y - uy * AXIS_BUBBLE_MM };
    path(`M ${num(c.x + AXIS_BUBBLE_MM)} ${num(c.y)} A ${AXIS_BUBBLE_MM} ${AXIS_BUBBLE_MM} 0 1 0 ${num(c.x - AXIS_BUBBLE_MM)} ${num(c.y)}`
      + ` A ${AXIS_BUBBLE_MM} ${AXIS_BUBBLE_MM} 0 1 0 ${num(c.x + AXIS_BUBBLE_MM)} ${num(c.y)}`, colour, 0.25);
    text(c.x, c.y + 1.2, a.label, 3.5, colour, "middle");
  }

  // drawings
  for (const d of m.drawings) {
    if (!isVisible(m, d)) continue;
    const colour = colourOf(d);
    if (d.type === "text") {
      const p = at(d.position);
      text(p.x, p.y, d.text, d.heightMm / scale, colour, "start", -d.rotationDeg);
    } else if (d.type === "dimension") {
      if (d.start.x === d.end.x && d.start.y === d.end.y) continue;
      const l = dimensionLine(d);
      const [a, bb, s, e] = [at(l.a), at(l.b), at(d.start), at(d.end)];
      path(`M ${pt(a)} L ${pt(bb)} M ${pt(s)} L ${pt(a)} M ${pt(e)} L ${pt(bb)}`, colour, 0.18);
      let angle = Math.atan2(bb.y - a.y, bb.x - a.x) / DEG;
      if (angle > 90 || angle <= -90) angle += 180;
      const r = angle * DEG, mid = { x: (a.x + bb.x) / 2, y: (a.y + bb.y) / 2 };
      text(mid.x + Math.sin(r) * 0.8, mid.y - Math.cos(r) * 0.8, (l.lengthMm / 1000).toFixed(2),
        DIMENSION_TEXT_MM, colour, "middle", angle);
    } else {
      const width = d.type === "polyline" || d.type === "curve" ? 0.3 : 0.25;
      let data = "", cursor: Point | null = null;
      for (const q of primitives(d)) {
        if (q.kind === "segment") {
          const a = at(q.a), e = at(q.b);
          data += cursor && cursor.x === a.x && cursor.y === a.y ? ` L ${pt(e)}` : ` M ${pt(a)} L ${pt(e)}`;
          cursor = e;
        } else {
          const r = q.r / scale, s = at(polar(q.c, q.r, q.start));
          if (q.sweep >= 360) {
            const c = at(q.c);
            data += ` M ${num(c.x + r)} ${num(c.y)} A ${num(r)} ${num(r)} 0 1 0 ${num(c.x - r)} ${num(c.y)}`
              + ` A ${num(r)} ${num(r)} 0 1 0 ${num(c.x + r)} ${num(c.y)}`;
          } else {
            const e = at(polar(q.c, q.r, q.start + q.sweep));
            data += ` M ${pt(s)} A ${num(r)} ${num(r)} 0 ${q.sweep > 180 ? 1 : 0} 0 ${pt(e)}`;
          }
          cursor = null;
        }
      }
      if (data) path(data.trim(), colour, width);
    }
  }

  // frame and title block
  const left = SHEET_MARGIN_MM, top = SHEET_MARGIN_MM, right = widthMm - SHEET_MARGIN_MM, bottom = heightMm - SHEET_MARGIN_MM;
  const split = bottom - TITLE_BLOCK_MM;
  path(`M ${left} ${top} L ${right} ${top} L ${right} ${bottom} L ${left} ${bottom} Z`, BLACK, 0.5);
  path(`M ${left} ${split} L ${right} ${split}`, BLACK, 0.35);
  text(left + 3, split + 7, o.title, 5, BLACK);
  text(left + 3, split + 14, `${o.scaleLabel ?? "Scale"} 1:${scale}  —  ${o.paper}  —  ${o.dateText}`, 3.5, BLACK);

  // scale bar at the right of the title block
  const bar = niceBarMetres(scale);
  const bx = right - 5 - bar.lengthMm, by = split + 10;
  path(`M ${num(bx)} ${by} L ${num(bx + bar.lengthMm)} ${by} M ${num(bx)} ${by - 2} L ${num(bx)} ${by} M ${num(bx + bar.lengthMm)} ${by - 2} L ${num(bx + bar.lengthMm)} ${by}`, BLACK, 0.5);
  text(bx, by + 4.5, "0", 2.5, BLACK, "middle");
  text(bx + bar.lengthMm, by + 4.5, `${bar.lengthM} m`, 2.5, BLACK, "middle");

  return { widthMm, heightMm, scale, fits, requiredScale, extentMm: { width: extentW, height: extentH }, scaleBar: bar, items };
}
