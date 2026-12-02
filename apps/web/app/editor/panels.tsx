"use client";

import { polygonPerimeterMm, polygonTwiceAreaMm2, type BuildingModel, type Point } from "@smart-engineer/building-model";
import { drawingLength, type Command } from "@smart-engineer/cad-engine";
import { DRAWING_LABELS, metres } from "./labels";

function Measures({ ring }: { ring: Point[] }) {
  try {
    const area = Number(polygonTwiceAreaMm2(ring)) / 2e6;
    return (
      <>
        <dt>مساحت</dt><dd>{area.toFixed(2)} m²</dd>
        <dt>محیط</dt><dd>{metres(polygonPerimeterMm(ring))} m</dd>
      </>
    );
  } catch {
    return <><dt>مساحت</dt><dd>قابل محاسبه نیست (مرز خودمتقاطع)</dd></>;
  }
}

export function Layers({ model, active, hasSelection, onActive, run, newId }: {
  model: BuildingModel; active: string; hasSelection: boolean;
  onActive: (id: string) => void; run: (c: Command) => void;
  newId: () => string;
}) {
  return (
    <>
      <h2>لایه‌ها</h2>
      <ul className="layers">
        {model.layers.map((l) => (
          <li key={l.id}>
            <input type="radio" name="layer" aria-label={`لایه فعال: ${l.name}`} checked={active === l.id}
              onChange={() => onActive(l.id)} />
            <input type="color" aria-label="رنگ" key={l.color} defaultValue={l.color}
              onBlur={(e) => e.target.value !== l.color && run({ type: "updateLayer", id: l.id, changes: { color: e.target.value } })} />
            <input className="name" aria-label="نام لایه" key={l.name} defaultValue={l.name} maxLength={200}
              onBlur={(e) => e.target.value !== l.name && run({ type: "updateLayer", id: l.id, changes: { name: e.target.value } })} />
            <label><input type="checkbox" checked={l.visible}
              onChange={() => run({ type: "updateLayer", id: l.id, changes: { visible: !l.visible } })} />نمایش</label>
            <label><input type="checkbox" checked={l.locked}
              onChange={() => run({ type: "updateLayer", id: l.id, changes: { locked: !l.locked } })} />قفل</label>
            <button disabled={model.layers.length === 1} onClick={() => run({ type: "removeLayer", id: l.id })}>حذف لایه</button>
          </li>
        ))}
      </ul>
      <button onClick={() => run({ type: "addLayer", layer: {
        id: newId(), name: `لایه ${model.layers.length + 1}`, color: "#e6aa3c", visible: true, locked: false } })}>
        لایه جدید
      </button>
      {hasSelection && <p className="note">برای انتقال انتخاب‌شده‌ها از بخش مشخصات استفاده کنید.</p>}
    </>
  );
}

export function Properties({ model, selection, run }: {
  model: BuildingModel; selection: string[]; run: (c: Command) => void;
}) {
  const selected = model.drawings.filter((d) => selection.includes(d.id));
  const one = selected.length === 1 ? selected[0]! : null;
  return (
    <>
      <h2>مشخصات</h2>
      <p>اجزا: {model.drawings.length} — انتخاب‌شده: {selected.length}</p>
      {one && (
        <dl>
          <dt>نوع</dt><dd>{DRAWING_LABELS[one.type]}</dd>
          {(one.type === "circle" || one.type === "arc") && (
            <><dt>شعاع</dt><dd>{metres(one.radiusMm)} m</dd></>
          )}
          {one.type === "arc" && (
            <><dt>زاویه‌ها</dt><dd>{one.startDeg.toFixed(1)}° → {one.endDeg.toFixed(1)}°</dd></>
          )}
          {one.type === "text" && (
            <><dt>متن</dt><dd>{one.text}</dd><dt>ارتفاع حروف</dt><dd>{metres(one.heightMm)} m</dd></>
          )}
          {one.type === "dimension" && <><dt>مقدار</dt><dd>{metres(drawingLength({ ...one, offsetMm: 0 }))} m</dd></>}
          {one.type === "polyline" && one.closed ? <Measures ring={one.points} /> : one.type !== "circle" && one.type !== "text" && one.type !== "dimension" && (
            <><dt>طول</dt><dd>{metres(drawingLength(one))} m</dd></>
          )}
        </dl>
      )}
      {selected.length > 0 && (
        <label>لایه انتخاب‌شده‌ها
          <select value={one?.layerId ?? ""}
            onChange={(e) => run({ type: "setDrawingLayer", ids: selection, layerId: e.target.value })}>
            <option value="" disabled>…</option>
            {model.layers.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
      )}
      <h2>زمین</h2>
      {model.site.boundary ? (
        <>
          <dl>
            <dt>تعداد رأس</dt><dd>{model.site.boundary.length}</dd>
            <Measures ring={model.site.boundary} />
          </dl>
          <button onClick={() => run({ type: "setSite", boundary: null })}>حذف مرز زمین</button>
        </>
      ) : <p>مرز زمین ثبت نشده است.</p>}
    </>
  );
}
