import { GeometryError, MAX_COORD_MM, isValidPoint, validatePolygon, type Point } from "./geometry.js";

export const SCHEMA_VERSION = 7;
export const MAX_AXES = 500;
export const MAX_AXIS_LABEL = 20;
export const MAX_TEXT_LENGTH = 500;
export const MAX_LAYERS = 200;
export const MAX_DRAWINGS = 20_000;
export const MAX_POLYLINE_POINTS = 5000;
export const DEFAULT_LAYER_ID = "layer-0";
export const MAX_LEVELS = 200;
export const MAX_ELEMENTS = 20_000;
export const MAX_OPENINGS = 50_000;

export type ApprovalStatus = "unapproved" | "approved";

/**
 * `hidden`: the level is not shown or printed and cannot be picked; `locked`: nothing on it can be edited.
 * Both are a view of the project that is saved with it; they say nothing about the building.
 */
export interface Level { id: string; name: string; elevationMm: number; hidden: boolean; locked: boolean }

export interface Wall {
  id: string;
  type: "wall";
  levelId: string;
  locked: boolean;
  approval: ApprovalStatus;
  start: Point;
  end: Point;
  thicknessMm: number;
  heightMm: number;
}

/**
 * Version 6. A door or window in a wall: `offsetMm` is where it starts along the wall (from the wall's start
 * point), `widthMm` how far it extends, `sillMm` its height above the floor. For a door, `hinge` is the end of the
 * opening the leaf is hinged at and `swing` the side of the wall (looking from start to end) the leaf opens to.
 * A window ignores both, but they are always present.
 */
export interface Opening {
  id: string;
  type: "door" | "window";
  wallId: string;
  locked: boolean;
  offsetMm: number;
  widthMm: number;
  heightMm: number;
  sillMm: number;
  hinge: "start" | "end";
  swing: "left" | "right";
}

export interface Layer { id: string; name: string; color: string; visible: boolean; locked: boolean }

interface DrawingBase {
  id: string;
  layerId: string;
  /** null: not bound to a level (for example site drafting) */
  levelId: string | null;
  locked: boolean;
}
export interface LineDrawing extends DrawingBase { type: "line"; start: Point; end: Point }
export interface PolylineDrawing extends DrawingBase { type: "polyline"; points: Point[]; closed: boolean }
export interface CircleDrawing extends DrawingBase { type: "circle"; center: Point; radiusMm: number }
/** Counter-clockwise from startDeg to endDeg, angles in [0, 360). */
export interface ArcDrawing extends DrawingBase { type: "arc"; center: Point; radiusMm: number; startDeg: number; endDeg: number }
/** Smooth curve through the points (Catmull-Rom). */
export interface CurveDrawing extends DrawingBase { type: "curve"; points: Point[]; closed: boolean }
/** Version 4. Text anchored at its lower-left corner; rotation counter-clockwise in [0, 360). */
export interface TextDrawing extends DrawingBase { type: "text"; position: Point; text: string; heightMm: number; rotationDeg: number }
/**
 * Version 4. Aligned dimension of the distance start -> end. offsetMm is the distance of the dimension
 * line from the measured line, positive to the left of the direction start -> end. The value shown is
 * always computed from the points; it is never stored.
 */
export interface DimensionDrawing extends DrawingBase { type: "dimension"; start: Point; end: Point; offsetMm: number }
export type Drawing = LineDrawing | PolylineDrawing | CircleDrawing | ArcDrawing | CurveDrawing
  | TextDrawing | DimensionDrawing;

/** A structural grid line, drawn from start to end and named by its label ("A", "1", ...). Labels are unique. */
export interface Axis { id: string; label: string; start: Point; end: Point }

export interface BuildingModel {
  schemaVersion: typeof SCHEMA_VERSION;
  units: "mm";
  site: { boundary: Point[] | null; northAngleDeg: number | null };
  levels: Level[];
  elements: Wall[];
  layers: Layer[];
  drawings: Drawing[];
  axes: Axis[];
  openings: Opening[];
}

/** Missing data stays null; it is never guessed. */
export function emptyModel(): BuildingModel {
  return { schemaVersion: SCHEMA_VERSION, units: "mm",
    site: { boundary: null, northAngleDeg: null }, levels: [], elements: [],
    layers: [defaultLayer()], drawings: [], axes: [], openings: [] };
}

export function defaultLayer(): Layer {
  return { id: DEFAULT_LAYER_ID, name: "لایه پایه", color: "#e6e9ec", visible: true, locked: false };
}

/** Brings a stored model of any supported version to the current one. Never drops data. */
export function upgradeModel(raw: unknown): BuildingModel {
  const version = (raw as { schemaVersion?: unknown } | null)?.schemaVersion;
  if (version === SCHEMA_VERSION) return raw as BuildingModel;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1 || version > 6) throw new Error("unsupported_schema_version");
  // one step at a time: 2 added layers and drawings, 3 and 4 only drawing types, 5 the axes, 6 the openings, 7 the level view
  let m = raw as Record<string, unknown>;
  if (version === 1) m = { ...m, layers: [defaultLayer()], drawings: [] };
  if (version <= 4) m = { ...m, axes: [] };
  if (version <= 5) m = { ...m, openings: [] };
  m = { ...m, schemaVersion: SCHEMA_VERSION,
    levels: Array.isArray(m.levels) ? m.levels.map((l: object) => ({ ...l, hidden: false, locked: false })) : m.levels };
  return m as unknown as BuildingModel;
}

/**
 * Semantic checks on an already well-typed model. Returns error codes in a stable order.
 * Structural (shape/type) validation is done by the backend schema.
 */
export function checkModel(m: BuildingModel): string[] {
  const errors: string[] = [];
  if (m.levels.length > MAX_LEVELS) errors.push("too_many_levels");
  if (m.elements.length > MAX_ELEMENTS) errors.push("too_many_elements");
  if (m.layers.length === 0) errors.push("no_layers");
  if (m.layers.length > MAX_LAYERS) errors.push("too_many_layers");
  if (m.drawings.length > MAX_DRAWINGS) errors.push("too_many_drawings");
  if (m.axes.length > MAX_AXES) errors.push("too_many_axes");
  if (m.openings.length > MAX_OPENINGS) errors.push("too_many_openings");
  const ids = [m.levels, m.elements, m.layers, m.drawings, m.axes, m.openings].flatMap((list) => list.map((i) => i.id));
  if (new Set(ids).size !== ids.length) errors.push("duplicate_id");
  if (m.site.boundary !== null) {
    try { validatePolygon(m.site.boundary); }
    catch (e) { if (!(e instanceof GeometryError)) throw e; errors.push(`site_${e.code}`); }
  }
  const levelIds = new Set(m.levels.map((l) => l.id));
  if (m.levels.some((l) => Math.abs(l.elevationMm) > MAX_COORD_MM)) errors.push("invalid_elevation");
  if (m.elements.some((e) => !levelIds.has(e.levelId))) errors.push("unknown_level");
  if (m.elements.some((e) => !isValidPoint(e.start) || !isValidPoint(e.end))) errors.push("invalid_coordinate");
  if (m.elements.some((e) => e.start.x === e.end.x && e.start.y === e.end.y)) errors.push("zero_length_wall");
  const layerIds = new Set(m.layers.map((l) => l.id));
  if (m.drawings.some((d) => !layerIds.has(d.layerId))) errors.push("unknown_layer");
  if (m.drawings.some((d) => d.levelId !== null && !levelIds.has(d.levelId))) errors.push("unknown_drawing_level");
  for (const code of DRAWING_ERRORS) {
    if (m.drawings.some((d) => drawingError(d) === code)) errors.push(code);
  }
  if (m.axes.some((a) => !isValidAxis(a))) errors.push("invalid_axis");
  const labels = m.axes.map((a) => axisKey(a.label));
  if (new Set(labels).size !== labels.length) errors.push("duplicate_axis_label");
  const walls = new Map(m.elements.map((w) => [w.id, w]));
  if (m.openings.some((o) => !walls.has(o.wallId))) errors.push("unknown_wall");
  if (m.openings.some((o) => openingError(o, walls.get(o.wallId)))) errors.push("invalid_opening");
  if (overlappingOpenings(m.openings)) errors.push("overlapping_openings");
  return errors;
}

/** True when the opening cannot be valid: bad numbers, outside its wall's length or taller than the wall. */
export function openingError(o: Opening, wall: Wall | undefined): boolean {
  const whole = [o.offsetMm, o.widthMm, o.heightMm, o.sillMm];
  if (!whole.every((v) => Number.isInteger(v) && v <= MAX_COORD_MM) || o.offsetMm < 0 || o.sillMm < 0
    || o.widthMm <= 0 || o.heightMm <= 0) return true;
  if (!wall) return false; // reported as unknown_wall
  if (o.sillMm + o.heightMm > wall.heightMm) return true;
  if (![wall.start.x, wall.start.y, wall.end.x, wall.end.y].every(Number.isInteger)) return false; // invalid_coordinate
  // exact: (offset + width)^2 <= length^2, in whole millimetres
  const dx = BigInt(wall.end.x - wall.start.x), dy = BigInt(wall.end.y - wall.start.y), reach = BigInt(o.offsetMm + o.widthMm);
  return reach * reach > dx * dx + dy * dy;
}

/** Two openings of one wall may touch but not overlap. */
export function overlappingOpenings(openings: Opening[]): boolean {
  const byWall = new Map<string, Opening[]>();
  for (const o of openings) byWall.set(o.wallId, [...(byWall.get(o.wallId) ?? []), o]);
  for (const list of byWall.values()) {
    const sorted = [...list].sort((a, b) => a.offsetMm - b.offsetMm);
    if (sorted.some((o, i) => i > 0 && sorted[i - 1]!.offsetMm + sorted[i - 1]!.widthMm > o.offsetMm)) return true;
  }
  return false;
}

/** Labels are compared without case and surrounding spaces. */
export const axisKey = (label: string) => label.trim().toLowerCase();

export function isValidAxis(a: Axis): boolean {
  const same = a.start.x === a.end.x && a.start.y === a.end.y;
  return a.label.trim() !== "" && a.label.length <= MAX_AXIS_LABEL && !a.label.includes("\u0000") &&
    isValidPoint(a.start) && isValidPoint(a.end) && !same;
}

const DRAWING_ERRORS = ["invalid_drawing_coordinate", "degenerate_drawing"] as const;

/** Geometry check of one drawing; null when it is usable. */
export function drawingError(d: Drawing): (typeof DRAWING_ERRORS)[number] | null {
  const points = d.type === "line" || d.type === "dimension" ? [d.start, d.end]
    : d.type === "polyline" || d.type === "curve" ? d.points
    : d.type === "text" ? [d.position] : [d.center];
  if (!points.every(isValidPoint)) return "invalid_drawing_coordinate";
  const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
  if (d.type === "text") {
    const blank = d.text.trim() === "" || d.text.length > MAX_TEXT_LENGTH || d.text.includes("\u0000");
    if (!Number.isInteger(d.heightMm) || d.heightMm <= 0 || blank) return "degenerate_drawing";
    if (d.heightMm > MAX_COORD_MM) return "invalid_drawing_coordinate";
    return Number.isFinite(d.rotationDeg) && d.rotationDeg >= 0 && d.rotationDeg < 360 ? null : "degenerate_drawing";
  }
  if (d.type === "dimension") {
    if (!Number.isInteger(d.offsetMm) || Math.abs(d.offsetMm) > MAX_COORD_MM) return "invalid_drawing_coordinate";
    return same(d.start, d.end) ? "degenerate_drawing" : null;
  }
  if (d.type === "circle" || d.type === "arc") {
    if (!Number.isInteger(d.radiusMm) || d.radiusMm <= 0) return "degenerate_drawing";
    if (d.radiusMm > MAX_COORD_MM) return "invalid_drawing_coordinate";
    if (d.type === "arc") {
      const angle = (v: number) => Number.isFinite(v) && v >= 0 && v < 360;
      if (!angle(d.startDeg) || !angle(d.endDeg) || d.startDeg === d.endDeg) return "degenerate_drawing";
    }
    return null;
  }
  const closed = d.type !== "line" && d.closed;
  if (points.length < (closed ? 3 : 2)) return "degenerate_drawing";
  if (points.some((p, i) => i > 0 && same(p, points[i - 1]!))) return "degenerate_drawing";
  if (closed && same(points[0]!, points[points.length - 1]!)) return "degenerate_drawing";
  return null;
}
