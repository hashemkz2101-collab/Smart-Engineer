import { GeometryError, MAX_COORD_MM, isValidPoint, validatePolygon, type Point } from "./geometry.js";

export const SCHEMA_VERSION = 1;
export const MAX_LEVELS = 200;
export const MAX_ELEMENTS = 20_000;

export type ApprovalStatus = "unapproved" | "approved";

export interface Level { id: string; name: string; elevationMm: number }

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

export interface BuildingModel {
  schemaVersion: typeof SCHEMA_VERSION;
  units: "mm";
  site: { boundary: Point[] | null; northAngleDeg: number | null };
  levels: Level[];
  elements: Wall[];
}

/** Missing data stays null; it is never guessed. */
export function emptyModel(): BuildingModel {
  return { schemaVersion: SCHEMA_VERSION, units: "mm",
    site: { boundary: null, northAngleDeg: null }, levels: [], elements: [] };
}

/**
 * Semantic checks on an already well-typed model. Returns error codes in a stable order.
 * Structural (shape/type) validation is done by the backend schema.
 */
export function checkModel(m: BuildingModel): string[] {
  const errors: string[] = [];
  if (m.levels.length > MAX_LEVELS) errors.push("too_many_levels");
  if (m.elements.length > MAX_ELEMENTS) errors.push("too_many_elements");
  const ids = [...m.levels.map((l) => l.id), ...m.elements.map((e) => e.id)];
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
  return errors;
}
