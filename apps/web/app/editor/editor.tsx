"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { checkModel, upgradeModel, type Point } from "@smart-engineer/building-model";
import { ApiError, type ProjectDetail } from "@smart-engineer/api-client";
import {
  CadError, boundsOf, createHistory, execute, finish, fit, gridStep, isVisible, ortho, parseCoordinate,
  parseLength, pick, redo, snap, toolClick, undo, zoomAt,
  type Command, type History, type Snap, type ToolContext, type ToolName, type ToolResult,
  type Transform, type View,
} from "@smart-engineer/cad-engine";
import { api, message } from "../session";
import { Canvas } from "./canvas";
import { Layers, Properties } from "./panels";
import { HINTS, SNAP_LABELS, TOOLS, errorText, metres } from "./labels";

// crypto.randomUUID is missing on plain http pages, getRandomValues is not
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)),
  (b) => b.toString(16).padStart(2, "0")).join("");

export function Editor({ project, onClose }: { project: ProjectDetail; onClose: () => void }) {
  const [history, setHistory] = useState<History>(() => createHistory(upgradeModel(project.model)));
  const [saved, setSaved] = useState(history.present);
  const [version, setVersion] = useState(project.current_version);
  const [saving, setSaving] = useState(false);
  const [tool, setToolName] = useState<ToolName>("select");
  const [points, setPoints] = useState<Point[]>([]);
  const [cursor, setCursor] = useState<Snap | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [activeLayer, setActiveLayer] = useState(history.present.layers[0]!.id);
  const [options, setOptions] = useState({ objects: true, grid: true, ortho: false });
  const [view, setView] = useState<View>({ scale: 0.05, offsetX: 0, offsetY: 0 });
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [status, setStatus] = useState("");
  const [typed, setTyped] = useState("");
  const area = useRef<HTMLDivElement>(null);
  const fitted = useRef(false);

  const model = history.present;
  const dirty = model !== saved;
  const layer = model.layers.find((l) => l.id === activeLayer) ?? model.layers[0]!;
  const selection = picked.filter((id) => model.drawings.some((d) => d.id === id && isVisible(model, d)));

  const fitAll = useCallback((width: number, height: number) => {
    setView(fit(boundsOf(model.drawings, model.site.boundary ?? []), width, height));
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

  function setTool(next: ToolName) { setToolName(next); setPoints([]); setStatus(""); }

  function run(command: Command) {
    try {
      setHistory(execute(history, command));
      setStatus("");
    } catch (error) {
      if (!(error instanceof CadError)) throw error;
      setStatus(errorText(error.code));
    }
  }

  const context = (): ToolContext => ({ layerId: layer.id, selection, newId });

  function apply(result: ToolResult) {
    setPoints(result.points);
    if (result.command) run(result.command);
  }

  function snapped(world: Point): Snap {
    const result = snap(model, world, {
      toleranceMm: 10 / view.scale, objects: options.objects,
      gridMm: options.grid ? gridStep(view.scale) : null, extra: points,
    });
    const last = points[points.length - 1];
    const constrain = options.ortho && last && !["rectangle", "circle"].includes(tool) &&
      (result.kind === "grid" || result.kind === "free");
    return constrain ? { ...result, point: ortho(last, result.point) } : result;
  }

  function addPoint(point: Point) {
    if (tool === "select" || tool === "pan") return;
    if ((tool === "move" || tool === "copy") && selection.length === 0) {
      return setStatus(errorText("nothing_selected"));
    }
    if (!layer.visible && !["site", "move", "copy"].includes(tool)) return setStatus("لایه فعال پنهان است.");
    apply(toolClick(tool, points, point, context()));
  }

  function onPick(world: Point, additive: boolean) {
    if (tool !== "select") return addPoint(snapped(world).point);
    const hit = pick(model, world, 8 / view.scale);
    if (!hit) { if (!additive) setPicked([]); return; }
    if (!additive) setPicked([hit.id]);
    else setPicked(selection.includes(hit.id) ? selection.filter((id) => id !== hit.id) : [...selection, hit.id]);
  }

  function submitTyped(event: FormEvent) {
    event.preventDefault();
    const base = points[points.length - 1] ?? null;
    const radius = tool === "circle" && base ? parseLength(typed) : null;
    const point = radius !== null ? { x: base!.x + radius, y: base!.y } : parseCoordinate(typed, base);
    if (!point) return setStatus("مختصات نامعتبر است. نمونه: 3.5,2 یا @4,0 یا @5<90");
    setTyped("");
    setStatus("");
    addPoint(point);
  }

  function transform(kind: "rotate" | "mirrorX" | "mirrorY") {
    const b = boundsOf(model.drawings.filter((d) => selection.includes(d.id)));
    if (!b) return setStatus(errorText("nothing_selected"));
    const x = Math.round((b.minX + b.maxX) / 2), y = Math.round((b.minY + b.maxY) / 2);
    const t: Transform = kind === "rotate" ? { kind: "rotate90", about: { x, y } }
      : kind === "mirrorX" ? { kind: "mirror", axis: "x", at: x } : { kind: "mirror", axis: "y", at: y };
    run({ type: "transform", ids: selection, transform: t });
  }

  async function save() {
    if (saving || !dirty) return;
    const snapshot = model;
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

  function close() {
    if (!dirty || window.confirm("تغییرات ذخیره‌نشده از بین می‌رود. پروژه بسته شود؟")) onClose();
  }

  const remove = () => run({ type: "remove", ids: selection });

  // re-subscribed on every render so the handler always sees current state
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const command = e.ctrlKey || e.metaKey;
      if (command && e.code === "KeyS") { e.preventDefault(); void save(); return; }
      if ((e.target as HTMLElement).closest("input, select, textarea")) return;
      if (command && e.code === "KeyZ") { e.preventDefault(); setHistory(e.shiftKey ? redo : undo); }
      else if (command && e.code === "KeyY") { e.preventDefault(); setHistory(redo); }
      else if (e.key === "Escape") { if (points.length) setPoints([]); else { setPicked([]); setTool("select"); } }
      else if (e.key === "Enter" && !(e.target as HTMLElement).closest("button")) apply(finish(tool, points, context()));
      else if (e.key === "Delete" && selection.length) remove();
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
        <span role="group" aria-label="ابزارها">
          {TOOLS.map(([name, label]) => (
            <button key={name} aria-pressed={tool === name} onClick={() => setTool(name)}>{label}</button>
          ))}
        </span>
        <span role="group" aria-label="ویرایش">
          <button disabled={!["polyline", "site"].includes(tool) || points.length < 2}
            onClick={() => apply(finish(tool, points, context()))}>اتمام</button>
          <button disabled={!selection.length} onClick={() => transform("rotate")}>چرخش ۹۰°</button>
          <button disabled={!selection.length} onClick={() => transform("mirrorX")}>قرینه افقی</button>
          <button disabled={!selection.length} onClick={() => transform("mirrorY")}>قرینه عمودی</button>
          <button disabled={!selection.length} onClick={remove}>پاک‌کردن</button>
          <button disabled={!history.past.length} onClick={() => setHistory(undo)}>واگرد</button>
          <button disabled={!history.future.length} onClick={() => setHistory(redo)}>ازنو</button>
        </span>
        <span role="group" aria-label="نما">
          <button onClick={() => zoom(1.25)}>بزرگ‌نمایی</button>
          <button onClick={() => zoom(0.8)}>کوچک‌نمایی</button>
          <button onClick={() => fitAll(size.width, size.height)}>نمایش کل</button>
        </span>
        <button className="save" disabled={saving || !dirty} onClick={() => void save()}>ذخیره</button>
      </header>
      <div className="workspace">
        <aside className="left">
          <Layers model={model} active={layer.id} hasSelection={selection.length > 0}
            onActive={setActiveLayer} run={run} newId={newId} />
        </aside>
        <div className="canvas-area" ref={area}>
          <Canvas model={model} view={view} size={size} tool={tool} points={points} cursor={cursor}
            selection={new Set(selection)} showGrid={options.grid} onView={setView}
            onMove={(p) => setCursor(snapped(p))} onPick={onPick} />
        </div>
        <aside className="right"><Properties model={model} selection={selection} run={run} /></aside>
      </div>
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
        <span data-testid="save-state">نسخه {version} — {saving ? "در حال ذخیره" : dirty ? "ذخیره‌نشده" : "بدون تغییر"}</span>
        <span role="status">{status || HINTS[tool]}</span>
      </footer>
    </div>
  );
}
