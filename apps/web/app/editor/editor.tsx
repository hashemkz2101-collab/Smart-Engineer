"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { MAX_TEXT_LENGTH, checkModel, upgradeModel, type Point } from "@smart-engineer/building-model";
import { ApiError, type DraftOut, type ProjectDetail } from "@smart-engineer/api-client";
import {
  CadError, MULTI_POINT_TOOLS, POINT_TOOLS, SELECTION_TOOLS, applyCommand, applyInput, boundsOf, corner,
  createHistory, execute, extend, fieldsFor, finish, fit, gridStep, isVisible, liveValues, offset,
  gripsOf, moveGrip, movedOffset, openingCentre, openingOnWall, ortho, parseCoordinate, parseLength, pick, pickOpening, pickWall, redo, replaceModel, selectInBox, selectOpeningsInBox, snap, toScreen, toolClick, trim, undo, zoomAt,
  type Command, type Field, type History, type OpeningSize, type Snap, type ToolContext, type ToolName, type ToolResult,
  type Transform, type Values, type View,
} from "@smart-engineer/cad-engine";
import { api, message } from "../session";
import { Canvas } from "./canvas";
import { DynamicBox, type BoxField } from "./dynamic-box";
import { DxfDialog } from "./dxf-dialog";
import { PrintDialog } from "./print-dialog";
import { Axes, Layers, Levels, Openings, Properties, Walls } from "./panels";
import {
  FIELD_LABELS, HINTS, dxfErrorText, SNAP_LABELS, TOOL_GROUPS, TOOL_PARAMS, errorText, metres, parameterMm, type Param,
} from "./labels";

const AUTOSAVE_MS = 2000; // quiet time after the last change before the draft is sent

// crypto.randomUUID is missing on plain http pages, getRandomValues is not
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)),
  (b) => b.toString(16).padStart(2, "0")).join("");

export function Editor({ project, onClose }: { project: ProjectDetail; onClose: () => void }) {
  const [history, setHistory] = useState<History>(() => createHistory(upgradeModel(project.model)));
  const [saved, setSaved] = useState(history.present);
  const [version, setVersion] = useState(project.current_version);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [tool, setToolName] = useState<ToolName>("select");
  const [points, setPoints] = useState<Point[]>([]);
  const [cursor, setCursor] = useState<Snap | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [activeLayer, setActiveLayer] = useState(history.present.layers[0]!.id);
  const [activeLevel, setActiveLevel] = useState<string | null>(null);
  const [options, setOptions] = useState({ objects: true, grid: true, ortho: false });
  const [view, setView] = useState<View>({ scale: 0.05, offsetX: 0, offsetY: 0 });
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [status, setStatus] = useState("");
  const [typed, setTyped] = useState("");
  const [pointer, setPointer] = useState<Point | null>(null);
  const [values, setValues] = useState<Values>({});
  const [params, setParams] = useState<Record<Param, string>>(
    { distance: "0.5", filletRadius: "0.5", chamferFirst: "0.5", chamferSecond: "0.5", text: "", textHeight: "0.25", axisLabel: "", wallThickness: "0.2", wallHeight: "3",
      doorWidth: "0.9", doorHeight: "2.1", windowWidth: "1.2", windowHeight: "1.2", windowSill: "0.9" });
  const [first, setFirst] = useState<{ id: string; point: Point } | null>(null);
  const [anchor, setAnchor] = useState<Point | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const fitted = useRef(false);

  const real = history.present;
  const dirty = real !== saved;
  // Level display and lock are view state of this editor: they are not stored in the model.
  // the level view is part of the project: it is saved, and a change of it can be undone
  const hiddenLevels = useMemo<ReadonlySet<string>>(() => new Set(real.levels.filter((l) => l.hidden).map((l) => l.id)), [real.levels]);
  const lockedLevels = useMemo<ReadonlySet<string>>(() => new Set(real.levels.filter((l) => l.locked).map((l) => l.id)), [real.levels]);
  /** What the user sees and can pick: drawings of hidden levels are left out, those of locked levels are locked. */
  const model = useMemo(() => {
    if (!hiddenLevels.size && !lockedLevels.size) return real;
    const drawings = real.drawings
      .filter((d) => !(d.levelId && hiddenLevels.has(d.levelId)))
      .map((d) => (d.levelId && lockedLevels.has(d.levelId) && !d.locked ? { ...d, locked: true } : d));
    const elements = real.elements
      .filter((w) => !hiddenLevels.has(w.levelId))
      .map((w) => (lockedLevels.has(w.levelId) && !w.locked ? { ...w, locked: true } : w));
    const shown = new Set(elements.map((w) => w.id));
    const levelOf = new Map(real.elements.map((w) => [w.id, w.levelId]));
    const openings = real.openings.filter((o) => shown.has(o.wallId))
      .map((o) => (lockedLevels.has(levelOf.get(o.wallId)!) && !o.locked ? { ...o, locked: true } : o));
    return { ...real, drawings, elements, openings };
  }, [real, hiddenLevels, lockedLevels]);
  const toggleLevel = (id: string, kind: "hidden" | "locked") => {
    const level = real.levels.find((l) => l.id === id);
    if (!level || !attempt(() => ({ type: "updateLevel", id, changes: { [kind]: !level[kind] } }))) return;
    if (kind === "hidden") setPicked((ids) => ids.filter((i) => real.drawings.find((d) => d.id === i)?.levelId !== id));
  };
  const layer = model.layers.find((l) => l.id === activeLayer) ?? model.layers[0]!;
  const [gripDrag, setGripDrag] = useState<{ id: string; index: number } | null>(null);
  const [openingDrag, setOpeningDrag] = useState<string | null>(null);
  // Autosave: the unsaved state is kept on the server as a draft (not a version) so that closing
  // the browser or a crash loses nothing. A found draft is offered, never applied silently.
  const [draft, setDraft] = useState<DraftOut | null>(null);
  const [draftState, setDraftState] = useState("");
  const draftOnServer = useRef(false);

  useEffect(() => {
    let alive = true;
    api.readDraft(project.id).then((found) => {
      if (!alive || found.base_version !== project.current_version) return;
      if (JSON.stringify(upgradeModel(found.model)) === JSON.stringify(upgradeModel(project.model))) {
        void api.deleteDraft(project.id).catch(() => undefined); // nothing differs from the saved version
      } else setDraft(found);
    }).catch(() => undefined); // no draft (404) or offline: nothing to offer
    return () => { alive = false; };
  }, [project.id, project.current_version, project.model]);

  useEffect(() => {
    if (draft) return; // an offered draft waits for the user's choice and must not be overwritten
    if (!dirty) {
      if (draftOnServer.current) {
        draftOnServer.current = false;
        setDraftState("");
        void api.deleteDraft(project.id).catch(() => undefined);
      }
      return;
    }
    if (saving) return;
    const snapshot = real;
    const timer = setTimeout(() => {
      if (checkModel(snapshot).length) return;
      api.saveDraft(project.id, version, snapshot)
        .then(() => { draftOnServer.current = true; setDraftState("پیش‌نویس ذخیره شد"); })
        .catch(() => setDraftState("پیش‌نویس ذخیره نشد"));
    }, AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [real, dirty, saving, version, draft, project.id]);

  function restoreDraft() {
    if (!draft) return;
    draftOnServer.current = true;
    setHistory((h) => replaceModel(h, upgradeModel(draft.model)));
    setStatus("پیش‌نویس بازیابی شد؛ ذخیره کنید.");
    setDraft(null);
  }

  const [discarding, setDiscarding] = useState(false);
  /** The banner stays until the server has really deleted the draft, so a reload right after cannot bring it back. */
  function discardDraft() {
    setDiscarding(true);
    api.deleteDraft(project.id)
      .then(() => { draftOnServer.current = false; setDraft(null); })
      .catch((e: unknown) => setStatus(message(e)))
      .finally(() => setDiscarding(false));
  }

  const selection = picked.filter((id) => model.drawings.some((d) => d.id === id && isVisible(model, d)));
  /** a wall is selected on its own: by a click on the canvas or a click in the wall list */
  const selectedWall = picked.length === 1 ? model.elements.find((w) => w.id === picked[0]) ?? null : null;
  /** likewise a door or window: by a click on the canvas or on its row in the list */
  const selectedOpening = picked.length === 1 ? model.openings.find((o) => o.id === picked[0]) ?? null : null;
  /** doors and windows can be picked several at a time, but only among themselves */
  const selectedOpenings = picked.filter((id) => model.openings.some((o) => o.id === id));
  const onlyOpenings = selectedOpenings.length > 0 && selectedOpenings.length === picked.length;
  const pickOpenings = (ids: string[], additive: boolean) =>
    setPicked(additive && onlyOpenings ? [...new Set([...selectedOpenings, ...ids])] : ids);
  const toggleOpening = (id: string, additive: boolean) =>
    setPicked(additive && onlyOpenings ? (selectedOpenings.includes(id) ? selectedOpenings.filter((i) => i !== id) : [...selectedOpenings, id]) : [id]);

  const fitAll = useCallback((width: number, height: number) => {
    setView(fit(boundsOf(model.drawings, [...(model.site.boundary ?? []), ...model.axes.flatMap((a) => [a.start, a.end])]), width, height));
  }, [model]);

  useEffect(() => {
    const node = area.current!;
    const observer = new ResizeObserver(() => setSize({ width: node.clientWidth, height: node.clientHeight }));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!fitted.current && size.width > 0) { fitted.current = true; fitAll(size.width, size.height); }
  }, [size, fitAll]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function setTool(next: ToolName) { setToolName(next); reset(); setStatus(""); }

  /** Forgets the half-finished step of the current tool. */
  function reset() { setPoints([]); setValues({}); setFirst(null); leaveBox(); }

  function leaveBox() {
    const focused = document.activeElement as HTMLElement | null;
    if (focused && box.current?.contains(focused)) focused.blur();
    setAnchor(null);
  }

  /** Builds and executes a command, showing why when it is not possible. */
  function attempt(make: () => Command): boolean {
    try {
      const command = make();
      if (touchesLockedLevel(command)) { setStatus("طبقه این جزء قفل است."); return false; }
      setHistory(execute(history, command));
      setStatus("");
      return true;
    } catch (error) {
      if (!(error instanceof CadError)) throw error;
      setStatus(errorText(error.code));
      return false;
    }
  }

  /** Ids that a command changes or removes; a drawing on a locked level may not be among them. */
  function touchesLockedLevel(command: Command): boolean {
    if (!lockedLevels.size) return false;
    if (command.type === "removeOpenings") {
      return command.ids.some((id) => {
        const wallId = real.openings.find((o) => o.id === id)?.wallId;
        const levelId = real.elements.find((w) => w.id === wallId)?.levelId;
        return !!levelId && lockedLevels.has(levelId);
      });
    }
    if (command.type === "addOpening" || command.type === "updateOpening" || command.type === "removeOpening") {
      const wallId = command.type === "addOpening" ? command.opening.wallId : real.openings.find((o) => o.id === command.id)?.wallId;
      const levelId = real.elements.find((w) => w.id === wallId)?.levelId;
      return !!levelId && lockedLevels.has(levelId);
    }
    if (command.type === "updateWall" || command.type === "removeWall") {
      const levelId = real.elements.find((w) => w.id === command.id)?.levelId;
      return !!levelId && lockedLevels.has(levelId);
    }
    const ids = "ids" in command ? command.ids : "id" in command && command.type === "edit" ? [command.id]
      : command.type === "replace" ? command.remove : [];
    return ids.some((id) => {
      const levelId = real.drawings.find((d) => d.id === id)?.levelId;
      return !!levelId && lockedLevels.has(levelId);
    });
  }

  const run = (command: Command) => attempt(() => command);

  const context = (): ToolContext =>
    ({ layerId: layer.id, selection, newId, levelId: model.levels.some((l) => l.id === activeLevel) ? activeLevel : null, text: params.text, textHeightMm: parameterMm(params.textHeight) ?? undefined,
      axisLabel: params.axisLabel, axisLabels: model.axes.map((a) => a.label),
      wallThicknessMm: parameterMm(params.wallThickness) ?? undefined, wallHeightMm: parameterMm(params.wallHeight) ?? undefined });

  function apply(result: ToolResult) {
    setPoints(result.points);
    // a typed axis name is used once; the next axis is named automatically again
    if (result.command && run(result.command) && result.command.type === "addAxis") {
      setParams((p) => ({ ...p, axisLabel: "" }));
    }
  }

  function snapped(world: Point): Snap {
    const result = snap(model, world, {
      toleranceMm: 10 / view.scale, objects: options.objects,
      gridMm: options.grid ? gridStep(view.scale) : null, extra: points,
    });
    const last = points[points.length - 1];
    const constrain = options.ortho && last &&
      !["rectangle", "circle", "arc", "arcCenter", "scale"].includes(tool) &&
      (result.kind === "grid" || result.kind === "free");
    return constrain ? { ...result, point: ortho(last, result.point) } : result;
  }

  /** Why the current point tool cannot take a point, if it cannot. */
  function blocked(): string | null {
    if (tool === "text") {
      if (params.text.trim() === "") return "متن را در کادر بنویسید.";
      if (params.text.length > MAX_TEXT_LENGTH) return `متن بیش از ${MAX_TEXT_LENGTH} نویسه است.`;
      if (!(parameterMm(params.textHeight) ?? 0)) return "ارتفاع حروف نامعتبر است.";
    }
    if (tool === "wall") {
      if (!model.levels.some((l) => l.id === activeLevel)) return "برای کشیدن دیوار ابتدا یک طبقه بسازید و فعال کنید.";
      if (!(parameterMm(params.wallThickness) ?? 0) || !(parameterMm(params.wallHeight) ?? 0)) return "ضخامت یا ارتفاع دیوار نامعتبر است.";
    }
    if (SELECTION_TOOLS.includes(tool)) return selection.length ? null : errorText("nothing_selected");
    if (activeLevel && hiddenLevels.has(activeLevel)) return "طبقه فعال پنهان است.";
    if (activeLevel && lockedLevels.has(activeLevel) && !SELECTION_TOOLS.includes(tool)) return "طبقه فعال قفل است.";
    return !layer.visible && tool !== "site" && tool !== "axis" ? "لایه فعال پنهان است." : null;
  }

  /** A click or Enter at `point`, constrained by whatever is typed in the box next to the cursor. */
  function addInput(point: Point, typedValues: Values) {
    if (!POINT_TOOLS.includes(tool)) return;
    const reason = blocked();
    if (reason) return setStatus(reason);
    const result = applyInput(tool, points, point, typedValues, context());
    if (!result) return setStatus("مقدار واردشده نامعتبر است.");
    setValues({});
    leaveBox();
    setStatus("");
    apply(result);
  }

  function pickObject(world: Point) {
    const hit = pick(model, world, 8 / view.scale);
    if (tool === "offset" && first) {
      const distanceMm = parameterMm(params.distance);
      if (distanceMm === null) return setStatus(errorText("invalid_distance"));
      setFirst(null);
      return attempt(() => offset(model, first.id, distanceMm, world, newId));
    }
    if (!hit) return setStatus("روی یک جزء کلیک کنید.");
    if (tool === "trim") return attempt(() => trim(model, hit.id, world, newId));
    if (tool === "extend") return attempt(() => extend(model, hit.id, world));
    if (!first) { setStatus(""); return setFirst({ id: hit.id, point: world }); }
    const radiusMm = parameterMm(params.filletRadius);
    const d1 = parameterMm(params.chamferFirst), d2 = parameterMm(params.chamferSecond);
    if (tool === "fillet" ? radiusMm === null : d1 === null || d2 === null) {
      return setStatus(errorText("invalid_distance"));
    }
    setFirst(null);
    attempt(() => corner(model,
      tool === "fillet" ? { kind: "fillet", radiusMm: radiusMm! } : { kind: "chamfer", first: d1!, second: d2! },
      first.id, first.point, hit.id, world, newId));
  }

  function onMove(world: Point) {
    setPointer(world);
    setCursor(snapped(world));
  }

  /** Double click in select mode: a text goes straight to its text field, other drawings are selected. */
  function onOpen(world: Point) {
    if (tool !== "select") return;
    const hit = pick(model, world, 8 / view.scale);
    if (!hit) return;
    setPicked([hit.id]);
    if (hit.type === "text") {
      // the properties panel shows the field after this render
      requestAnimationFrame(() => {
        const field = document.querySelector<HTMLInputElement>('[data-testid="edit-text"]');
        field?.focus();
        field?.select();
      });
    }
  }

  /** The door and window tools: one click on a wall places the opening there. */
  function placeOpening(world: Point) {
    const type = tool === "door" ? "door" : "window";
    const wall = pickWall(model, world, 8 / view.scale);
    if (!wall) return setStatus("روی یک دیوار کلیک کنید.");
    const size = type === "door"
      ? { widthMm: parameterMm(params.doorWidth), heightMm: parameterMm(params.doorHeight), sillMm: 0 }
      : { widthMm: parameterMm(params.windowWidth), heightMm: parameterMm(params.windowHeight), sillMm: parameterMm(params.windowSill) };
    if (!size.widthMm || !size.heightMm || size.sillMm === null) return setStatus("اندازهٔ در یا پنجره نامعتبر است.");
    attempt(() => ({ type: "addOpening", opening: openingOnWall(wall, world, type, size as OpeningSize, newId()) }));
  }

  function onPick(world: Point, additive: boolean) {
    onMove(world);
    if (tool === "door" || tool === "window") return placeOpening(world);
    if (POINT_TOOLS.includes(tool)) return addInput(snapped(world).point, values);
    leaveBox();
    if (tool !== "select") return pickObject(world);
    const hit = pick(model, world, 8 / view.scale);
    if (!hit) {
      const opening = pickOpening(model, world, 8 / view.scale);
      if (opening) return toggleOpening(opening.id, additive);
      const wall = pickWall(model, world, 8 / view.scale);
      if (wall) return setPicked([wall.id]);
      if (!additive) setPicked([]);
      return;
    }
    if (!additive) setPicked([hit.id]);
    else setPicked(selection.includes(hit.id) ? selection.filter((id) => id !== hit.id) : [...selection, hit.id]);
  }

  function submitTyped(event: FormEvent) {
    event.preventDefault();
    const base = points[points.length - 1] ?? null;
    const radius = tool === "circle" && base ? parseLength(typed) : null;
    const point = radius !== null ? { x: base!.x + radius, y: base!.y } : parseCoordinate(typed, base);
    if (!point) return setStatus("مختصات نامعتبر است. نمونه: 3.5,2 یا @4,0 یا @5<90");
    if (!POINT_TOOLS.includes(tool)) return setStatus("این ابزار نقطه نمی‌گیرد.");
    const reason = blocked();
    if (reason) return setStatus(reason);
    setTyped("");
    setStatus("");
    apply(toolClick(tool, points, point, context()));
  }

  function mirror(axis: "x" | "y") {
    const b = boundsOf(model.drawings.filter((d) => selection.includes(d.id)));
    if (!b) return setStatus(errorText("nothing_selected"));
    const at = axis === "x" ? Math.round((b.minX + b.maxX) / 2) : Math.round((b.minY + b.maxY) / 2);
    const transform: Transform = { kind: "mirror", axis, at };
    run({ type: "transform", ids: selection, transform });
  }

  const fields: Field[] = fieldsFor(tool, points);
  const parameters = TOOL_PARAMS[tool] ?? [];
  const live = cursor ? liveValues(tool, points, cursor.point) : {};
  const boxFields: BoxField[] = [
    ...fields.map((f) => ({
      key: f, label: FIELD_LABELS[f], value: values[f] ?? "",
      placeholder: live[f] === undefined ? "" : live[f]!.toFixed(f === "angle" || f === "sweep" ? 1 : 3),
    })),
    ...parameters.map((p) => ({ key: p, label: FIELD_LABELS[p], value: params[p], placeholder: "", text: p === "text" || p === "axisLabel" })),
  ];
  const changeField = (key: string, value: string) => {
    if (parameters.includes(key as Param)) setParams((p) => ({ ...p, [key]: value }));
    else setValues((v) => ({ ...v, [key]: value }));
  };

  function enterBox() {
    if (!POINT_TOOLS.includes(tool)) return leaveBox();
    const empty = fields.every((f) => !values[f]?.trim());
    if (empty && MULTI_POINT_TOOLS.includes(tool)) { leaveBox(); return apply(finish(tool, points, context())); }
    if (cursor) addInput(cursor.point, values);
  }

  // the selected drawing's draggable points (one drawing, select tool, not locked)
  const gripTarget = tool === "select" && selection.length === 1
    ? model.drawings.find((d) => d.id === selection[0]) ?? null : null;
  const grips = gripTarget && !gripTarget.locked ? gripsOf(gripTarget) : [];

  // the selected door or window can be dragged along its wall by a handle in its middle
  const openingWall = selectedOpening ? model.elements.find((w) => w.id === selectedOpening.wallId) ?? null : null;
  const openingGrip = tool === "select" && selectedOpening && !selectedOpening.locked && openingWall
    && openingWall.approval !== "approved" ? openingCentre(openingWall, selectedOpening) : null;

  function onOpeningGripEnd(world: Point) {
    const id = openingDrag;
    setOpeningDrag(null);
    const target = id && model.openings.find((o) => o.id === id);
    if (!target) return;
    const offsetMm = movedOffset(model, target, snapped(world).point);
    if (offsetMm !== target.offsetMm) run({ type: "updateOpening", id: target.id, changes: { offsetMm } });
  }

  function onGripEnd(world: Point) {
    const drag = gripDrag;
    setGripDrag(null);
    const target = drag && model.drawings.find((d) => d.id === drag.id);
    if (!drag || !target) return;
    const to = snapped(world).point;
    const from = gripsOf(target)[drag.index];
    if (!from || (from.x === to.x && from.y === to.y)) return; // a click on the grip moves nothing
    run({ type: "edit", id: drag.id, edit: { point: { index: drag.index, to } } });
  }

  function onBox(from: Point, to: Point, additive: boolean) {
    const ids = selectInBox(model, from, to);
    if (!ids.length) { // no drawing in the box: the doors and windows in it
      const openings = selectOpeningsInBox(model, from, to);
      if (openings.length) return pickOpenings(openings, additive);
    }
    setPicked(additive ? [...new Set([...selection, ...ids])] : ids);
  }

  function preview() {
    const none = { drawings: [], guide: [] as Point[], ring: null as Point[] | null };
    if (gripDrag && cursor) {
      const target = model.drawings.find((d) => d.id === gripDrag.id);
      const moved = target && moveGrip(target, gripDrag.index, cursor.point);
      return { ...none, drawings: moved ? [{ ...moved, id: "grip-preview" }] : [] };
    }
    if (first) return { ...none, drawings: model.drawings.filter((d) => d.id === first.id) };
    if (!cursor || !points.length || blocked()) return none;
    let count = 0;
    const ctx: ToolContext = { ...context(), newId: () => `preview${count++}` };
    // while a value is half typed, fall back to the free cursor
    const result = applyInput(tool, points, cursor.point, values, ctx) ??
      applyInput(tool, points, cursor.point, {}, ctx)!;
    const command = result.command ??
      (MULTI_POINT_TOOLS.includes(tool) ? finish(tool, result.points, ctx).command : null);
    const guide = result.points.length > points.length ? result.points : [...points, cursor.point];
    if (!command) return { ...none, guide };
    if (command.type === "setSite") return { ...none, ring: command.boundary };
    try {
      const changed = applyCommand(model, command).drawings.filter((d) => !model.drawings.includes(d));
      return { ...none, drawings: changed };
    } catch (error) {
      if (!(error instanceof CadError)) throw error;
      return { ...none, guide };
    }
  }

  async function save() {
    if (saving || !dirty) return;
    const snapshot = real;
    const errors = checkModel(snapshot);
    if (errors.length) return setStatus(`مدل نامعتبر است: ${errors.join(", ")}`);
    setSaving(true);
    setStatus("");
    try {
      const result = await api.saveVersion(project.id, version, snapshot);
      setVersion(result.current_version);
      setSaved(snapshot);
      setStatus("ذخیره شد.");
    } catch (error) {
      const code = error instanceof ApiError ? error.code : "";
      setStatus(code === "version_conflict"
        ? "نسخه جدیدتری روی سرور ذخیره شده است. تغییرات شما ذخیره نشد؛ برای دیدن نسخه جدید پروژه را ببندید و دوباره باز کنید."
        : code === "not_authenticated"
          ? "نشست منقضی شده است. در برگه دیگری وارد شوید و دوباره ذخیره کنید."
          : message(error));
    } finally {
      setSaving(false);
    }
  }

  async function exportDxf() {
    if (dirty) return setStatus("ابتدا ذخیره کنید؛ خروجی از آخرین نسخه ذخیره‌شده ساخته می‌شود.");
    try {
      const url = URL.createObjectURL(await api.exportDxf(project.id));
      const link = document.createElement("a");
      link.href = url;
      link.download = `project-v${version}.dxf`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setStatus("فایل DXF ساخته شد (میلی‌متر).");
    } catch (error) {
      setStatus(dxfErrorText(error instanceof ApiError ? error.code : "network_error"));
    }
  }

  function startImport() {
    if (dirty) return setStatus("ابتدا ذخیره کنید؛ ورود روی آخرین نسخه ذخیره‌شده انجام می‌شود.");
    setImporting(true);
  }

  function close() {
    if (!dirty || window.confirm("تغییرات ذخیره‌نشده از بین می‌رود. پروژه بسته شود؟")) onClose();
  }

  const remove = () => (selection.length ? run({ type: "remove", ids: selection })
    : selectedOpenings.length ? run({ type: "removeOpenings", ids: selectedOpenings })
      : selectedWall ? run({ type: "removeWall", id: selectedWall.id }) : false);

  // re-subscribed on every render so the handler always sees current state
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const command = e.ctrlKey || e.metaKey;
      if (command && e.code === "KeyS") { e.preventDefault(); void save(); return; }
      if ((e.target as HTMLElement).closest("input, select, textarea")) return;
      // typing a number goes straight into the box next to the cursor
      const input = box.current?.querySelector("input");
      const digit = !command && !e.altKey && /^[0-9۰-۹٠-٩.٫-]$/.test(e.key);
      if (input && (digit || (e.key === "Tab" && e.target === document.body))) {
        e.preventDefault();
        if (digit) changeField(boxFields[0]!.key, e.key);
        input.focus();
        return;
      }
      if (command && e.code === "KeyZ") { e.preventDefault(); setHistory(e.shiftKey ? redo : undo); }
      else if (command && e.code === "KeyY") { e.preventDefault(); setHistory(redo); }
      else if (e.key === "Escape") { setGripDrag(null); setOpeningDrag(null); if (points.length || first) reset(); else { setPicked([]); setTool("select"); } }
      else if (e.key === "Enter" && !(e.target as HTMLElement).closest("button")) apply(finish(tool, points, context()));
      else if (e.key === "Delete" && (selection.length || selectedWall || selectedOpenings.length)) remove();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const zoom = (factor: number) =>
    setView((v) => zoomAt(v, { x: size.width / 2, y: size.height / 2 }, factor));
  const toggle = (name: keyof typeof options, label: string) => (
    <label><input type="checkbox" checked={options[name]}
      onChange={() => setOptions({ ...options, [name]: !options[name] })} />{label}</label>
  );

  return (
    <div className="editor">
      <header>
        <button onClick={close}>بستن پروژه</button>
        <strong>{project.name}</strong>
        {TOOL_GROUPS.map(([group, tools]) => (
          <span role="group" aria-label={group} key={group}>
            {tools.map(([name, label]) => (
              <button key={name} aria-pressed={tool === name} onClick={() => setTool(name)}>{label}</button>
            ))}
          </span>
        ))}
        <span role="group" aria-label="ویرایش">
          <button disabled={!MULTI_POINT_TOOLS.includes(tool) || points.length < 2}
            onClick={() => apply(finish(tool, points, context()))}>اتمام</button>
          <button disabled={!selection.length} onClick={() => mirror("x")}>قرینه افقی</button>
          <button disabled={!selection.length} onClick={() => mirror("y")}>قرینه عمودی</button>
          <button disabled={!selection.length && !selectedWall && !selectedOpenings.length} onClick={remove}>پاک‌کردن</button>
          <button disabled={!history.past.length} onClick={() => setHistory(undo)}>واگرد</button>
          <button disabled={!history.future.length} onClick={() => setHistory(redo)}>ازنو</button>
        </span>
        <span role="group" aria-label="نما">
          <button onClick={() => zoom(1.25)}>بزرگ‌نمایی</button>
          <button onClick={() => zoom(0.8)}>کوچک‌نمایی</button>
          <button onClick={() => fitAll(size.width, size.height)}>نمایش کل</button>
        </span>
        <span role="group" aria-label="DXF">
          <button onClick={() => void exportDxf()}>خروجی DXF</button>
          <button onClick={startImport}>ورود DXF</button>
        </span>
        <button onClick={() => setPrinting(true)}>چاپ / PDF</button>
        <button className="save" disabled={saving || !dirty} onClick={() => void save()}>ذخیره</button>
      </header>
      {draft && (
        <div className="draft-banner" role="alert" data-testid="draft-banner">
          <span>تغییرات ذخیره‌نشده‌ای از {new Date(draft.updated_at).toLocaleString("fa-IR")} پیدا شد.</span>
          <button disabled={discarding} onClick={restoreDraft}>بازیابی پیش‌نویس</button>
          <button disabled={discarding} onClick={discardDraft}>دور انداختن</button>
        </div>
      )}
      <div className="workspace">
        <aside className="left">
          <Axes model={model} run={run} />
          <Layers model={model} active={layer.id} hasSelection={selection.length > 0}
            onActive={setActiveLayer} run={run} newId={newId} />
          <Walls model={model} run={run} reject={setStatus} selected={selectedWall?.id ?? null} onSelect={(id) => setPicked([id])} />
          <Openings model={model} run={run} reject={setStatus} selected={new Set(selectedOpenings)} onSelect={toggleOpening} />
          <Levels model={real} hidden={hiddenLevels} locked={lockedLevels} onToggle={toggleLevel} active={model.levels.some((l) => l.id === activeLevel) ? activeLevel : null}
            onActive={setActiveLevel} run={run} reject={setStatus} newId={newId} />
        </aside>
        <div className="canvas-area" ref={area}>
          <Canvas model={model} view={view} size={size} tool={tool} preview={preview()} cursor={cursor}
            selection={new Set([...selection, ...(selectedWall ? [selectedWall.id] : []), ...selectedOpenings])} showGrid={options.grid} onView={setView}
            onMove={onMove} onPick={onPick} onOpen={onOpen} onBox={onBox} grips={grips}
            gripActive={gripDrag !== null} onGripStart={(index) => gripTarget && setGripDrag({ id: gripTarget.id, index })} onGripEnd={onGripEnd}
            openingGrip={openingGrip} openingActive={openingDrag !== null}
            openingPreview={openingDrag && cursor && selectedOpening?.id === openingDrag
              ? { ...selectedOpening, offsetMm: movedOffset(model, selectedOpening, cursor.point) } : null}
            onOpeningGripStart={() => selectedOpening && setOpeningDrag(selectedOpening.id)} onOpeningGripEnd={onOpeningGripEnd} />
          {pointer && boxFields.length > 0 && (
            <DynamicBox ref={box} fields={boxFields} at={anchor ?? toScreen(view, pointer)} area={size}
              onChange={changeField} onEnter={enterBox}
              onEscape={() => { setValues({}); leaveBox(); }}
              onFocus={() => setAnchor((a) => a ?? toScreen(view, pointer))} onLeave={() => setAnchor(null)} />
          )}
        </div>
        <aside className="right"><Properties model={model} selection={selection} run={run} reject={setStatus} /></aside>
      </div>
      {importing && (
        <DxfDialog projectId={project.id} version={version} levels={real.levels} onClose={() => setImporting(false)}
          onApply={(next) => { setHistory((h) => replaceModel(h, next)); setStatus("اجزای فایل DXF افزوده شد؛ ذخیره کنید."); }} />
      )}
      {printing && <PrintDialog model={model} title={project.name} onClose={() => setPrinting(false)} />}
      <footer>
        <form onSubmit={submitTyped}>
          <input aria-label="ورود مختصات" placeholder="x,y (متر)" dir="ltr" value={typed}
            onChange={(e) => setTyped(e.target.value)} />
        </form>
        <span dir="ltr">
          {cursor ? `X ${metres(cursor.point.x)}  Y ${metres(cursor.point.y)}` : "X —  Y —"}
        </span>
        <span>{cursor ? SNAP_LABELS[cursor.kind] : ""}</span>
        {toggle("objects", "چسبیدن به اجزا")}
        {toggle("grid", "شبکه")}
        {toggle("ortho", "راست‌گوشه")}
        <span dir="ltr">grid {metres(gridStep(view.scale))} m</span>
        <span data-testid="draft-state">{draftState}</span>
        <span data-testid="save-state">نسخه {version} — {saving ? "در حال ذخیره" : dirty ? "ذخیره‌نشده" : "بدون تغییر"}</span>
        <span role="status">{status || HINTS[tool]}</span>
      </footer>
    </div>
  );
}
