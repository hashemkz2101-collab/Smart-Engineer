"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type SVGAttributes } from "react";
import type { BuildingModel, Drawing, Opening, Point } from "@smart-engineer/building-model";
import { metres } from "./labels";
import {
  POINT_TOOLS, curveBeziers, dimensionLine, gridStep, isVisible, pan, polar, sweepDeg, toScreen, toWorld, openingSymbol, wallEdges, wallPieces, wallOutlines, zoomAt,
  type OpeningSymbol, type Snap, type ToolName, type View,
} from "@smart-engineer/cad-engine";

interface Props {
  model: BuildingModel;
  view: View;
  size: { width: number; height: number };
  tool: ToolName;
  /** what the next click would create or change */
  preview: { drawings: Drawing[]; guide: Point[]; ring: Point[] | null };
  cursor: Snap | null;
  selection: Set<string>;
  showGrid: boolean;
  onView: (update: (v: View) => View) => void;
  onMove: (world: Point) => void;
  onPick: (world: Point, additive: boolean) => void;
  /** window selection finished: drag from `from` to `to` (world coordinates) */
  onBox: (from: Point, to: Point, additive: boolean) => void;
  /** points of the selected drawing that can be dragged, and the drag of one of them */
  grips: Point[];
  gripActive: boolean;
  onGripStart: (index: number) => void;
  onGripEnd: (world: Point) => void;
  /** the handle of the selected door or window, the drag of it and how the opening looks meanwhile */
  openingGrip: Point | null;
  openingActive: boolean;
  openingPreview: Opening | null;
  onOpeningGripStart: () => void;
  onOpeningGripEnd: (world: Point) => void;
  onOpen: (world: Point) => void;
}

export function Canvas(props: Props) {
  const { model, view, size, tool, preview, cursor, selection } = props;
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<Point | null>(null);
  const press = useRef<{ at: Point; shift: boolean } | null>(null); // select tool: click or box, decided on release
  const [box, setBox] = useState<{ a: Point; b: Point } | null>(null);

  const screenOf = (e: { clientX: number; clientY: number }): Point => {
    const box = svg.current!.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };

  const onView = props.onView;
  useEffect(() => {
    const node = svg.current!;
    // React wheel listeners are passive, so the page would scroll while zooming
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const at = screenOf(e);
      onView((v) => zoomAt(v, at, Math.exp(-e.deltaY * 0.0015)));
    };
    node.addEventListener("wheel", wheel, { passive: false });
    return () => node.removeEventListener("wheel", wheel);
  }, [onView]);

  function down(e: ReactPointerEvent) {
    if (e.button === 1 || tool === "pan") {
      e.preventDefault();
      drag.current = screenOf(e);
      svg.current!.setPointerCapture(e.pointerId);
    } else if (e.button === 0 && tool === "select") {
      press.current = { at: screenOf(e), shift: e.shiftKey };
      svg.current!.setPointerCapture(e.pointerId);
      props.onMove(toWorld(view, press.current.at));
    } else if (e.button === 0) {
      props.onPick(toWorld(view, screenOf(e)), e.shiftKey);
    }
  }

  function up(e: ReactPointerEvent) {
    drag.current = null;
    const at = screenOf(e);
    if (props.gripActive) props.onGripEnd(toWorld(view, at));
    if (props.openingActive) props.onOpeningGripEnd(toWorld(view, at));
    const start = press.current;
    press.current = null;
    if (!start) return;
    setBox(null);
    if (Math.hypot(at.x - start.at.x, at.y - start.at.y) > 4) {
      props.onBox(toWorld(view, start.at), toWorld(view, at), start.shift);
    } else props.onPick(toWorld(view, start.at), start.shift);
  }

  function move(e: ReactPointerEvent) {
    const at = screenOf(e);
    if (press.current && Math.hypot(at.x - press.current.at.x, at.y - press.current.at.y) > 4) {
      setBox({ a: press.current.at, b: at });
    }
    if (drag.current) {
      const dx = at.x - drag.current.x, dy = at.y - drag.current.y;
      drag.current = at;
      onView((v) => pan(v, dx, dy));
    } else props.onMove(toWorld(view, at));
  }

  const s = (p: Point) => toScreen(view, p);
  const outlines = useMemo(() => wallOutlines(model.elements), [model.elements]);
  const edges = useMemo(() => wallEdges(model.elements, outlines, model.openings), [model.elements, outlines, model.openings]);
  const symbolPath = (symbol: OpeningSymbol) =>
    symbol.segments.map(([a, b]) => { const p = s(a), q = s(b); return `M${p.x},${p.y}L${q.x},${q.y}`; }).join("")
    + symbol.arcs.map((a) => { // counter-clockwise in the model is sweep-flag 0 on the y-down screen
      const p = s(polar(a.c, a.r, a.start)), q = s(polar(a.c, a.r, a.start + a.sweep)), r = a.r * view.scale;
      return `M${p.x},${p.y}A${r},${r} 0 0 0 ${q.x},${q.y}`;
    }).join("");
  const symbols = useMemo(() => model.openings.flatMap((o) => {
    const wall = model.elements.find((w) => w.id === o.wallId);
    return wall && !(wall.start.x === wall.end.x && wall.start.y === wall.end.y) ? [{ o, symbol: openingSymbol(wall, o) }] : [];
  }), [model.elements, model.openings]);
  const list = (ps: Point[]) => ps.map((p) => { const q = s(p); return `${q.x},${q.y}`; }).join(" ");

  function shape(d: Drawing, common: SVGAttributes<SVGElement>, key: string) {
    if (d.type === "arc") {
      const a = s(polar(d.center, d.radiusMm, d.startDeg)), b = s(polar(d.center, d.radiusMm, d.endDeg));
      const r = d.radiusMm * view.scale, large = sweepDeg(d.startDeg, d.endDeg) > 180 ? 1 : 0;
      // counter-clockwise in the model is sweep-flag 0 on the y-down screen
      return <path key={key} {...common} d={`M ${a.x} ${a.y} A ${r} ${r} 0 ${large} 0 ${b.x} ${b.y}`} />;
    }
    if (d.type === "text") {
      const q = s(d.position);
      return <text key={key} x={q.x} y={q.y} fill={common.stroke} stroke="none" fontSize={d.heightMm * view.scale}
        transform={`rotate(${-d.rotationDeg} ${q.x} ${q.y})`}>{d.text}</text>;
    }
    if (d.type === "dimension") {
      const l = dimensionLine(d), a = s(l.a), b = s(l.b), mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      let angle = (Math.atan2(l.uy, l.ux) * 180) / Math.PI;
      if (angle > 90 || angle < -90) angle += 180; // keep the figure upright
      return (
        <g key={key} {...common}>
          <polyline points={list([d.start, l.a])} /><polyline points={list([d.end, l.b])} />
          <polyline points={list([l.a, l.b])} />
          <text x={mid.x} y={mid.y - 4} textAnchor="middle" fill={common.stroke} stroke="none" fontSize={12}
            transform={`rotate(${-angle} ${mid.x} ${mid.y})`}>{metres(l.lengthMm)}</text>
        </g>
      );
    }
    if (d.type === "curve") {
      const at = (p: Point) => { const q = s(p); return `${q.x} ${q.y}`; };
      const parts = curveBeziers(d.points, d.closed);
      const path = parts.map((b) => `C ${at(b.c1)}, ${at(b.c2)}, ${at(b.to)}`).join(" ");
      return <path key={key} {...common} d={`M ${at(parts[0]!.from)} ${path}${d.closed ? " Z" : ""}`} />;
    }
    if (d.type === "circle") {
      const c = s(d.center);
      return <circle key={key} {...common} cx={c.x} cy={c.y} r={d.radiusMm * view.scale} />;
    }
    if (d.type === "line") return <polyline key={key} {...common} points={list([d.start, d.end])} />;
    return d.closed
      ? <polygon key={key} {...common} points={list(d.points)} />
      : <polyline key={key} {...common} points={list(d.points)} />;
  }

  const grid = [];
  if (props.showGrid) {
    const step = gridStep(view.scale);
    const a = toWorld(view, { x: 0, y: size.height }), b = toWorld(view, { x: size.width, y: 0 });
    for (let i = Math.ceil(a.x / step); i * step <= b.x; i++) {
      const x = s({ x: i * step, y: 0 }).x;
      grid.push(<line key={`x${i}`} x1={x} x2={x} y1={0} y2={size.height}
        className={i === 0 ? "axis" : i % 5 === 0 ? "grid major" : "grid"} />);
    }
    for (let i = Math.ceil(a.y / step); i * step <= b.y; i++) {
      const y = s({ x: 0, y: i * step }).y;
      grid.push(<line key={`y${i}`} y1={y} y2={y} x1={0} x2={size.width}
        className={i === 0 ? "axis" : i % 5 === 0 ? "grid major" : "grid"} />);
    }
  }

  return (
    <svg ref={svg} data-testid="canvas" width={size.width} height={size.height}
      className={tool === "pan" ? "panning" : "drawing"}
      onPointerDown={down} onPointerMove={move}
      onDoubleClick={(e) => props.onOpen(toWorld(view, screenOf(e)))}
      onPointerUp={up} onPointerCancel={() => { drag.current = null; press.current = null; setBox(null); }}>
      {grid}
      {model.axes.map((a) => {
        const p = s(a.start), q = s(a.end), len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
        const bubble = { x: p.x - ((q.x - p.x) / len) * 15, y: p.y - ((q.y - p.y) / len) * 15 }; // beyond the start
        return (
          <g key={a.id} className="structural" data-testid="axis">
            <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} />
            <circle cx={bubble.x} cy={bubble.y} r={11} />
            <text x={bubble.x} y={bubble.y} textAnchor="middle" dominantBaseline="central">{a.label}</text>
          </g>
        );
      })}
      {model.elements.map((w) => (
        <path key={w.id} className={`wall${w.approval === "approved" ? " approved" : ""}${selection.has(w.id) ? " selected" : ""}`}
          data-testid="wall"
          d={wallPieces(w, outlines.get(w.id) ?? [], model.openings).map((ring) => `M${list(ring).replace(/ /g, "L")}Z`).join("")} />
      ))}
      {edges.length > 0 && (
        <path className="wall-edges" data-testid="wall-edges"
          d={edges.map(([a, b]) => { const p = s(a), q = s(b); return `M${p.x},${p.y}L${q.x},${q.y}`; }).join("")} />
      )}
      {symbols.map(({ o, symbol }) => (
        <path key={o.id} className={`opening ${o.type}${selection.has(o.id) ? " selected" : ""}`} data-testid="opening"
          d={symbolPath(symbol)} />
      ))}
      {model.site.boundary && <polygon className="site" points={list(model.site.boundary)} />}
      {model.drawings.filter((d) => isVisible(model, d)).map((d) => shape(d, {
        fill: "none",
        stroke: selection.has(d.id) ? "#4cc2ff" : model.layers.find((l) => l.id === d.layerId)!.color,
        strokeWidth: selection.has(d.id) ? 3 : 1.5,
      }, d.id))}
      {preview.drawings.map((d) => shape(d, { className: "preview" }, `preview-${d.id}`))}
      {preview.ring && <polygon className="preview" points={list(preview.ring)} />}
      {preview.guide.length > 1 && <polyline className="preview" points={list(preview.guide)} />}
      {props.grips.map((g, i) => {
        const q = s(g);
        return <rect key={`grip-${i}`} data-testid="grip" className="grip" x={q.x - 5} y={q.y - 5} width={10} height={10}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.stopPropagation();
            e.preventDefault();
            svg.current!.setPointerCapture(e.pointerId);
            props.onGripStart(i);
          }} />;
      })}
      {props.openingPreview && (() => {
        const wall = model.elements.find((w) => w.id === props.openingPreview!.wallId);
        return wall && <path className="opening preview" d={symbolPath(openingSymbol(wall, props.openingPreview))} />;
      })()}
      {props.openingGrip && (() => {
        const q = s(props.openingGrip);
        return <rect data-testid="opening-grip" className="grip" x={q.x - 5} y={q.y - 5} width={10} height={10}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.stopPropagation();
            e.preventDefault();
            svg.current!.setPointerCapture(e.pointerId);
            props.onOpeningGripStart();
          }} />;
      })()}
      {box && <rect data-testid="select-box" className={box.b.x < box.a.x ? "selbox crossing" : "selbox"}
        x={Math.min(box.a.x, box.b.x)} y={Math.min(box.a.y, box.b.y)}
        width={Math.abs(box.b.x - box.a.x)} height={Math.abs(box.b.y - box.a.y)} />}
      {cursor && POINT_TOOLS.includes(tool) && (() => {
        const q = s(cursor.point);
        return cursor.kind !== "free" &&
          <rect className="marker" x={q.x - 5} y={q.y - 5} width={10} height={10} />;
      })()}
    </svg>
  );
}
