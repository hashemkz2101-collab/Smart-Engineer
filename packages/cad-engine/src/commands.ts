import {
  MAX_AXES, MAX_COORD_MM, MAX_DRAWINGS, MAX_ELEMENTS, MAX_LAYERS, MAX_LEVELS, axisKey, isValidPoint, drawingError, isValidAxis, validatePolygon, GeometryError,
  type Axis, type BuildingModel, type Drawing, type Layer, type Level, type Point, type Wall,
} from "@smart-engineer/building-model";
import { transformDrawing, type Transform } from "./geometry.js";
import { normaliseDeg } from "./primitives.js";
import { moveGrip } from "./select.js";

/** What can be changed after drawing: each field applies to the types noted. */
export interface DrawingEdit {
  text?: string; heightMm?: number; rotationDeg?: number; // text
  offsetMm?: number; // dimension
  radiusMm?: number; // circle and arc
  point?: { index: number; to: Point }; // one grip moved: see gripsOf
}
const EDITABLE: Record<string, (keyof DrawingEdit)[]> = {
  text: ["text", "heightMm", "rotationDeg", "point"], dimension: ["offsetMm", "point"],
  circle: ["radiusMm"], arc: ["radiusMm"], line: ["point"], polyline: ["point"], curve: ["point"],
};

/** A copy of the drawing with the edit applied; refuses fields the type does not have. */
export function editDrawing(d: Drawing, edit: DrawingEdit): Drawing {
  const keys = Object.keys(edit) as (keyof DrawingEdit)[];
  if (keys.length === 0 || keys.some((k) => !(EDITABLE[d.type] ?? []).includes(k))) throw new CadError("unsupported_object");
  const { point, ...fields } = edit;
  let next = { ...d, ...fields } as Drawing;
  if (point) {
    const moved = moveGrip(next, point.index, point.to);
    if (!moved) throw new CadError("unsupported_object");
    next = moved;
  }
  if (next.type === "text") next.rotationDeg = normaliseDeg(next.rotationDeg);
  return next;
}

export type Command =
  | { type: "add"; drawings: Drawing[] }
  | { type: "remove"; ids: string[] }
  | { type: "transform"; ids: string[]; transform: Transform }
  | { type: "copy"; ids: string[]; newIds: string[]; transform: Transform }
  | { type: "replace"; remove: string[]; add: Drawing[] } // result of trim, fillet and the like
  | { type: "edit"; id: string; edit: DrawingEdit }
  | { type: "addAxis"; axis: Axis }
  | { type: "updateAxis"; id: string; label: string }
  | { type: "removeAxis"; id: string }
  | { type: "setSite"; boundary: Point[] | null }
  | { type: "addLayer"; layer: Layer }
  | { type: "updateLayer"; id: string; changes: Partial<Omit<Layer, "id">> }
  | { type: "removeLayer"; id: string }
  | { type: "setDrawingLayer"; ids: string[]; layerId: string }
  | { type: "addLevel"; level: Level }
  | { type: "updateLevel"; id: string; changes: Partial<Omit<Level, "id">> }
  | { type: "removeLevel"; id: string }
  | { type: "setDrawingLevel"; ids: string[]; levelId: string | null }
  | { type: "addWall"; wall: Wall }
  | { type: "updateWall"; id: string; changes: { thicknessMm?: number; heightMm?: number } }
  | { type: "removeWall"; id: string };

export class CadError extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.name = "CadError"; this.code = code; }
}

function layerOf(m: BuildingModel, id: string): Layer {
  const layer = m.layers.find((l) => l.id === id);
  if (!layer) throw new CadError("unknown_layer");
  return layer;
}

function levelOf(m: BuildingModel, id: string): Level {
  const level = m.levels.find((l) => l.id === id);
  if (!level) throw new CadError("unknown_level");
  return level;
}

/** A wall as the client may create it: unapproved, on an existing level, with a length and a size. */
function checkedWall(m: BuildingModel, w: Wall): Wall {
  levelOf(m, w.levelId);
  if (w.approval !== "unapproved") throw new CadError("approval_not_allowed");
  if (!isValidPoint(w.start) || !isValidPoint(w.end)) throw new CadError("invalid_coordinate");
  if (w.start.x === w.end.x && w.start.y === w.end.y) throw new CadError("zero_length_wall");
  const size = (v: number) => Number.isInteger(v) && v > 0 && v <= MAX_COORD_MM;
  if (!size(w.thicknessMm) || !size(w.heightMm)) throw new CadError("invalid_wall_size");
  return w;
}

function wallOf(m: BuildingModel, id: string): Wall {
  const wall = m.elements.find((e) => e.id === id);
  if (!wall) throw new CadError("unknown_wall");
  if (wall.locked) throw new CadError("drawing_locked");
  return wall;
}

const levelKey = (name: string) => name.trim().toLowerCase();

/** A level as it will be stored: trimmed name (1-200 characters, unique), whole-millimetre elevation. */
function checkedLevel(m: BuildingModel, level: Level): Level {
  const name = typeof level.name === "string" ? level.name.trim() : "";
  if (name === "" || name.length > 200 || name.includes("\u0000")) throw new CadError("invalid_level_name");
  if (!Number.isInteger(level.elevationMm) || Math.abs(level.elevationMm) > MAX_COORD_MM) throw new CadError("invalid_elevation");
  if (m.levels.some((l) => l.id !== level.id && levelKey(l.name) === levelKey(name))) throw new CadError("duplicate_level_name");
  return { ...level, name };
}

function editableLayer(m: BuildingModel, id: string): void {
  if (layerOf(m, id).locked) throw new CadError("layer_locked");
}

/** The selected drawings, refusing missing or locked ones. */
function editable(m: BuildingModel, ids: string[]): Drawing[] {
  const wanted = new Set(ids);
  if (wanted.size === 0) throw new CadError("nothing_selected");
  const found = m.drawings.filter((d) => wanted.has(d.id));
  if (found.length !== wanted.size) throw new CadError("unknown_drawing");
  for (const d of found) {
    if (d.locked) throw new CadError("drawing_locked");
    editableLayer(m, d.layerId);
  }
  return found;
}

function checked(d: Drawing): Drawing {
  const error = drawingError(d);
  if (error) throw new CadError(error);
  return d;
}

function appended(m: BuildingModel, added: Drawing[]): Drawing[] {
  if (m.drawings.length + added.length > MAX_DRAWINGS) throw new CadError("too_many_drawings");
  const ids = new Set([...m.levels, ...m.elements, ...m.layers, ...m.drawings].map((i) => i.id));
  for (const d of added) {
    if (ids.has(d.id)) throw new CadError("duplicate_id");
    ids.add(d.id);
    editableLayer(m, d.layerId);
    checked(d);
  }
  return [...m.drawings, ...added];
}

/** Pure: returns a new model, or throws CadError and leaves the input unchanged. */
export function applyCommand(m: BuildingModel, c: Command): BuildingModel {
  switch (c.type) {
    case "add":
      return { ...m, drawings: appended(m, c.drawings) };
    case "remove": {
      editable(m, c.ids);
      const ids = new Set(c.ids);
      return { ...m, drawings: m.drawings.filter((d) => !ids.has(d.id)) };
    }
    case "transform": {
      editable(m, c.ids);
      const ids = new Set(c.ids), t = c.transform;
      return { ...m, drawings: m.drawings.map((d) => (ids.has(d.id) ? checked(transformDrawing(d, t)) : d)) };
    }
    case "copy": {
      if (c.newIds.length !== c.ids.length) throw new CadError("duplicate_id");
      // copying locked drawings is allowed; the copies start unlocked
      const copies = c.ids.map((id, i) => {
        const source = m.drawings.find((d) => d.id === id);
        if (!source) throw new CadError("unknown_drawing");
        return { ...transformDrawing(source, c.transform), id: c.newIds[i]!, locked: false };
      });
      if (copies.length === 0) throw new CadError("nothing_selected");
      return { ...m, drawings: appended(m, copies) };
    }
    case "replace": {
      editable(m, c.remove);
      const ids = new Set(c.remove);
      const rest = { ...m, drawings: m.drawings.filter((d) => !ids.has(d.id)) };
      return { ...m, drawings: appended(rest, c.add) };
    }
    case "edit": {
      const [target] = editable(m, [c.id]);
      const next = checked(editDrawing(target!, c.edit));
      return { ...m, drawings: m.drawings.map((d) => (d.id === c.id ? next : d)) };
    }
    case "addAxis": {
      if (m.axes.length >= MAX_AXES) throw new CadError("too_many_axes");
      const ids = [...m.levels, ...m.elements, ...m.layers, ...m.drawings, ...m.axes].map((i) => i.id);
      if (ids.includes(c.axis.id)) throw new CadError("duplicate_id");
      if (!isValidAxis(c.axis)) throw new CadError("invalid_axis");
      if (m.axes.some((a) => axisKey(a.label) === axisKey(c.axis.label))) throw new CadError("duplicate_axis_label");
      return { ...m, axes: [...m.axes, { ...c.axis, label: c.axis.label.trim() }] };
    }
    case "updateAxis": {
      const target = m.axes.find((a) => a.id === c.id);
      if (!target) throw new CadError("unknown_axis");
      const next = { ...target, label: c.label.trim() };
      if (!isValidAxis(next)) throw new CadError("invalid_axis");
      if (m.axes.some((a) => a.id !== c.id && axisKey(a.label) === axisKey(next.label))) throw new CadError("duplicate_axis_label");
      return { ...m, axes: m.axes.map((a) => (a.id === c.id ? next : a)) };
    }
    case "removeAxis":
      if (!m.axes.some((a) => a.id === c.id)) throw new CadError("unknown_axis");
      return { ...m, axes: m.axes.filter((a) => a.id !== c.id) };
    case "setSite": {
      if (c.boundary) {
        try { validatePolygon(c.boundary); }
        catch (e) { throw e instanceof GeometryError ? new CadError(`site_${e.code}`) : e; }
      }
      return { ...m, site: { ...m.site, boundary: c.boundary } };
    }
    case "addLayer": {
      if (m.layers.length >= MAX_LAYERS) throw new CadError("too_many_layers");
      const ids = [...m.levels, ...m.elements, ...m.layers, ...m.drawings].map((i) => i.id);
      if (ids.includes(c.layer.id)) throw new CadError("duplicate_id");
      return { ...m, layers: [...m.layers, c.layer] };
    }
    case "updateLayer":
      layerOf(m, c.id);
      return { ...m, layers: m.layers.map((l) => (l.id === c.id ? { ...l, ...c.changes } : l)) };
    case "removeLayer":
      layerOf(m, c.id);
      if (m.layers.length === 1) throw new CadError("last_layer");
      if (m.drawings.some((d) => d.layerId === c.id)) throw new CadError("layer_not_empty");
      return { ...m, layers: m.layers.filter((l) => l.id !== c.id) };
    case "addLevel": {
      if (m.levels.length >= MAX_LEVELS) throw new CadError("too_many_levels");
      const ids = [...m.levels, ...m.elements, ...m.layers, ...m.drawings, ...m.axes].map((i) => i.id);
      if (ids.includes(c.level.id)) throw new CadError("duplicate_id");
      return { ...m, levels: [...m.levels, checkedLevel(m, c.level)] };
    }
    case "updateLevel": {
      const next = checkedLevel(m, { ...levelOf(m, c.id), ...c.changes, id: c.id });
      return { ...m, levels: m.levels.map((l) => (l.id === c.id ? next : l)) };
    }
    case "removeLevel":
      levelOf(m, c.id);
      // nothing is unassigned silently: move the drawings first
      if (m.drawings.some((d) => d.levelId === c.id) || m.elements.some((e) => e.levelId === c.id)) {
        throw new CadError("level_not_empty");
      }
      return { ...m, levels: m.levels.filter((l) => l.id !== c.id) };
    case "setDrawingLevel": {
      editable(m, c.ids);
      if (c.levelId !== null) levelOf(m, c.levelId);
      const ids = new Set(c.ids);
      return { ...m, drawings: m.drawings.map((d) => (ids.has(d.id) ? { ...d, levelId: c.levelId } : d)) };
    }
    case "addWall": {
      if (m.elements.length >= MAX_ELEMENTS) throw new CadError("too_many_elements");
      const ids = [...m.levels, ...m.elements, ...m.layers, ...m.drawings, ...m.axes].map((i) => i.id);
      if (ids.includes(c.wall.id)) throw new CadError("duplicate_id");
      return { ...m, elements: [...m.elements, checkedWall(m, c.wall)] };
    }
    case "updateWall": {
      const target = wallOf(m, c.id);
      if (target.approval === "approved") throw new CadError("wall_approved");
      const next = checkedWall(m, { ...target, ...c.changes });
      return { ...m, elements: m.elements.map((e) => (e.id === c.id ? next : e)) };
    }
    case "removeWall":
      wallOf(m, c.id);
      return { ...m, elements: m.elements.filter((e) => e.id !== c.id) };
    case "setDrawingLayer": {
      editable(m, c.ids);
      editableLayer(m, c.layerId);
      const ids = new Set(c.ids);
      return { ...m, drawings: m.drawings.map((d) => (ids.has(d.id) ? { ...d, layerId: c.layerId } : d)) };
    }
  }
}

export interface History { past: BuildingModel[]; present: BuildingModel; future: BuildingModel[] }
export const HISTORY_LIMIT = 200;

export const createHistory = (model: BuildingModel): History => ({ past: [], present: model, future: [] });

export function execute(h: History, c: Command): History {
  const present = applyCommand(h.present, c);
  return { past: [...h.past, h.present].slice(-HISTORY_LIMIT), present, future: [] };
}

/** Replaces the model in one undoable step (for example after an import the user confirmed). */
export function replaceModel(h: History, present: BuildingModel): History {
  return { past: [...h.past, h.present].slice(-HISTORY_LIMIT), present, future: [] };
}

export function undo(h: History): History {
  const previous = h.past[h.past.length - 1];
  if (!previous) return h;
  return { past: h.past.slice(0, -1), present: previous, future: [h.present, ...h.future] };
}

export function redo(h: History): History {
  const [next, ...future] = h.future;
  if (!next) return h;
  return { past: [...h.past, h.present], present: next, future };
}
