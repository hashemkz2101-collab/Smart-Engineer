"use client";

import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import type { BuildingModel, Drawing, Point } from "@smart-engineer/building-model";
import {
  distance, gridStep, isVisible, pan, rectanglePoints, toScreen, toWorld, zoomAt,
  type Snap, type ToolName, type View,
} from "@smart-engineer/cad-engine";
import { metres } from "./labels";

interface Props {
  model: BuildingModel;
  view: View;
  size: { width: number; height: number };
  tool: ToolName;
  points: Point[];
  cursor: Snap | null;
  selection: Set<string>;
  showGrid: boolean;
  onView: (update: (v: View) => View) => void;
  onMove: (world: Point) => void;
  onPick: (world: Point, additive: boolean) => void;
}

export function Canvas(props: Props) {
  const { model, view, size, tool, points, cursor, selection } = props;
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<Point | null>(null);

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
    } else if (e.button === 0) {
      props.onPick(toWorld(view, screenOf(e)), e.shiftKey);
    }
  }

  function move(e: ReactPointerEvent) {
    const at = screenOf(e);
    if (drag.current) {
      const dx = at.x - drag.current.x, dy = at.y - drag.current.y;
      drag.current = at;
      onView((v) => pan(v, dx, dy));
    } else props.onMove(toWorld(view, at));
  }

  const s = (p: Point) => toScreen(view, p);
  const list = (ps: Point[]) => ps.map((p) => { const q = s(p); return `${q.x},${q.y}`; }).join(" ");

  function shape(d: Drawing, color: string, width: number, key: string) {
    const common = { stroke: color, strokeWidth: width, fill: "none" };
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

  const last = points[points.length - 1];
  let preview = null;
  if (cursor && last) {
    const to = cursor.point;
    const style = { className: "preview" };
    if (tool === "rectangle") preview = <polygon {...style} points={list(rectanglePoints(last, to))} />;
    else if (tool === "circle") {
      const c = s(last);
      preview = <circle {...style} cx={c.x} cy={c.y} r={distance(last, to) * view.scale} />;
    } else preview = <polyline {...style} points={list([...points, to])} />;
  }

  return (
    <svg ref={svg} data-testid="canvas" width={size.width} height={size.height}
      className={tool === "pan" ? "panning" : "drawing"}
      onPointerDown={down} onPointerMove={move}
      onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
      {grid}
      {model.site.boundary && <polygon className="site" points={list(model.site.boundary)} />}
      {model.drawings.filter((d) => isVisible(model, d)).map((d) => shape(
        d,
        selection.has(d.id) ? "#4cc2ff" : model.layers.find((l) => l.id === d.layerId)!.color,
        selection.has(d.id) ? 3 : 1.5,
        d.id,
      ))}
      {preview}
      {cursor && tool !== "select" && tool !== "pan" && (() => {
        const q = s(cursor.point);
        return (
          <g>
            {cursor.kind !== "free" && <rect className="marker" x={q.x - 5} y={q.y - 5} width={10} height={10} />}
            {last && <text x={q.x + 12} y={q.y - 10}>{metres(distance(last, cursor.point))} m</text>}
          </g>
        );
      })()}
    </svg>
  );
}
