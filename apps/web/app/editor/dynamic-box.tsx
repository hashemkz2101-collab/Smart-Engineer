"use client";

import type { KeyboardEvent, Ref } from "react";
import type { Point } from "@smart-engineer/building-model";

export interface BoxField { key: string; label: string; value: string; placeholder: string; text?: boolean }

const WIDTH = 176, ROW = 30, GAP = 16;

/** The input box that follows the cursor. Empty fields show the live value under the pointer. */
export function DynamicBox({ ref, fields, at, area, onChange, onEnter, onEscape, onFocus, onLeave }: {
  ref: Ref<HTMLDivElement>; fields: BoxField[]; at: Point; area: { width: number; height: number };
  onChange: (key: string, value: string) => void; onEnter: () => void; onEscape: () => void;
  onFocus: () => void; onLeave: () => void;
}) {
  const height = fields.length * ROW + 10;
  // beside the cursor, on the other side when there is no room
  const place = (from: number, own: number, room: number) =>
    Math.max(0, Math.min(from + GAP + own > room ? from - GAP - own : from + GAP, room - own));

  function key(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") { e.preventDefault(); onEnter(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onEscape(); }
    else if (e.key === "Tab") {
      e.preventDefault();
      const inputs = [...e.currentTarget.closest(".dynamic")!.querySelectorAll("input")];
      const next = inputs.indexOf(e.currentTarget) + (e.shiftKey ? -1 : 1);
      inputs[(next + inputs.length) % inputs.length]!.focus();
    }
  }

  return (
    <div ref={ref} className="dynamic" data-testid="dynamic"
      style={{ left: place(at.x, WIDTH, area.width), top: place(at.y, height, area.height) }}
      onFocus={onFocus}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) onLeave(); }}>
      {fields.map((f) => (
        <label key={f.key}>{f.label}
          <input value={f.value} placeholder={f.placeholder} inputMode={f.text ? "text" : "decimal"} autoComplete="off"
            onChange={(e) => onChange(f.key, e.target.value)} onKeyDown={key} />
        </label>
      ))}
    </div>
  );
}
