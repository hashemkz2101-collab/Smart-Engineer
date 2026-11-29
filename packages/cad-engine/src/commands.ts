import {
  MAX_DRAWINGS, MAX_LAYERS, drawingError, validatePolygon, GeometryError,
  type BuildingModel, type Drawing, type Layer, type Point,
} from "@smart-engineer/building-model";
import { mapPoints } from "./geometry.js";

export type Transform =
  | { kind: "translate"; dx: number; dy: number }
  | { kind: "rotate90"; about: Point } // counter-clockwise
  | { kind: "mirror"; axis: "x" | "y"; at: number }; // axis "x": vertical line x = at

export type Command =
  | { type: "add"; drawings: Drawing[] }
  | { type: "remove"; ids: string[] }
  | { type: "transform"; ids: string[]; transform: Transform }
  | { type: "copy"; ids: string[]; newIds: string[]; transform: Transform }
  | { type: "setSite"; boundary: Point[] | null }
  | { type: "addLayer"; layer: Layer }
  | { type: "updateLayer"; id: string; changes: Partial<Omit<Layer, "id">> }
  | { type: "removeLayer"; id: string }
  | { type: "setDrawingLayer"; ids: string[]; layerId: string };

export class CadError extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.name = "CadError"; this.code = code; }
}

function transformPoint(t: Transform): (p: Point) => Point {
  // "+ 0" turns -0 into 0
  if (t.kind === "translate") return (p) => ({ x: p.x + t.dx + 0, y: p.y + t.dy + 0 });
  if (t.kind === "rotate90") {
    const { x, y } = t.about;
    return (p) => ({ x: x - (p.y - y) + 0, y: y + (p.x - x) + 0 });
  }
  return t.axis === "x"
    ? (p) => ({ x: 2 * t.at - p.x + 0, y: p.y })
    : (p) => ({ x: p.x, y: 2 * t.at - p.y + 0 });
}

function layerOf(m: BuildingModel, id: string): Layer {
  const layer = m.layers.find((l) => l.id === id);
  if (!layer) throw new CadError("unknown_layer");
  return layer;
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
      const ids = new Set(c.ids), f = transformPoint(c.transform);
      return { ...m, drawings: m.drawings.map((d) => (ids.has(d.id) ? checked(mapPoints(d, f)) : d)) };
    }
    case "copy": {
      const f = transformPoint(c.transform);
      if (c.newIds.length !== c.ids.length) throw new CadError("duplicate_id");
      // copying locked drawings is allowed; the copies start unlocked
      const copies = c.ids.map((id, i) => {
        const source = m.drawings.find((d) => d.id === id);
        if (!source) throw new CadError("unknown_drawing");
        return { ...mapPoints(source, f), id: c.newIds[i]!, locked: false };
      });
      if (copies.length === 0) throw new CadError("nothing_selected");
      return { ...m, drawings: appended(m, copies) };
    }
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
