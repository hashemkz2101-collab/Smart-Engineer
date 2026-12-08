"use client";

import { polygonPerimeterMm, polygonTwiceAreaMm2, type BuildingModel, type Point } from "@smart-engineer/building-model";
import { drawingLength, normaliseNumberText, type Command, type DrawingEdit } from "@smart-engineer/cad-engine";
import { DRAWING_LABELS, metres } from "./labels";

/** A value in metres (or degrees) that is applied when the field loses focus or Enter is pressed. */
function Edit({ label, id, value, unit, onCommit, wide = false }: {
  label: string; id: string; value: string; unit: string; wide?: boolean;
  onCommit: (text: string) => void;
}) {
  return (
    <>
      <dt>{label}</dt>
      <dd className="edit">
        <input data-testid={id} aria-label={label} key={value} defaultValue={value} dir={wide ? "auto" : "ltr"}
          maxLength={wide ? 500 : 20}
          onBlur={(e) => {
            const typed = e.target.value;
            // show the applied value again; after a successful edit the new value replaces this field
            e.target.value = value;
            if (typed !== value) onCommit(typed);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            else if (e.key === "Escape") { e.currentTarget.value = value; e.currentTarget.blur(); e.stopPropagation(); }
          }} />
        {unit}
      </dd>
    </>
  );
}

/** Metres typed as text, with a sign when allowed, to whole millimetres; null when it is not a number. */
function toMm(text: string, signed = false): number | null {
  const clean = normaliseNumberText(text);
  return (signed ? /^[+-]?(\d+(\.\d*)?|\.\d+)$/ : /^(\d+(\.\d*)?|\.\d+)$/).test(clean) ? Math.round(Number(clean) * 1000) : null;
}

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

/** Structural grid: axes are drawn with the "محور" tool; here they are renamed and deleted. */
export function Axes({ model, run }: { model: BuildingModel; run: (c: Command) => boolean }) {
  return (
    <>
      <h2>محورها</h2>
      {model.axes.length === 0 ? <p className="note">محوری ثبت نشده است.</p> : (
        <ul className="axes">
          {model.axes.map((a) => (
            <li key={a.id}>
              <input aria-label={`نام محور ${a.label}`} data-testid="axis-label" key={a.label} defaultValue={a.label}
                maxLength={20} dir="auto"
                onBlur={(e) => {
                  const typed = e.target.value;
                  e.target.value = a.label; // a refused name leaves the old one in place
                  if (typed !== a.label) run({ type: "updateAxis", id: a.id, label: typed });
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                  else if (e.key === "Escape") { e.currentTarget.value = a.label; e.currentTarget.blur(); }
                }} />
              <span dir="ltr">{metres(Math.hypot(a.end.x - a.start.x, a.end.y - a.start.y))} m</span>
              <button aria-label={`حذف محور ${a.label}`} onClick={() => run({ type: "removeAxis", id: a.id })}>حذف</button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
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

export function Levels({ model, hidden, locked, onToggle, active, onActive, run, reject, newId }: {
  model: BuildingModel; hidden: ReadonlySet<string>; locked: ReadonlySet<string>; onToggle: (id: string, kind: "hidden" | "locked") => void; active: string | null; onActive: (id: string | null) => void;
  run: (c: Command) => boolean; reject: (message: string) => void; newId: () => string;
}) {
  const sorted = [...model.levels].sort((a, b) => a.elevationMm - b.elevationMm);
  const add = () => {
    const names = new Set(model.levels.map((l) => l.name.trim().toLowerCase()));
    let n = model.levels.length + 1;
    while (names.has(`طبقه ${n}`)) n += 1;
    const top = model.levels.reduce((m, l) => Math.max(m, l.elevationMm), -Infinity);
    run({ type: "addLevel", level: { id: newId(), name: `طبقه ${n}`, elevationMm: model.levels.length ? top + 3000 : 0, hidden: false, locked: false } });
  };
  return (
    <>
      <h2>طبقه‌ها</h2>
      <p className="note">اجزای تازه روی طبقه فعال قرار می‌گیرند. نمایش و قفل طبقه همراه پروژه ذخیره می‌شود؛ طبقهٔ پنهان دیده و چاپ نمی‌شود و طبقهٔ قفل‌شده ویرایش نمی‌شود.</p>
      <ul className="levels">
        <li><label><input type="radio" name="level" aria-label="طبقه فعال: بدون طبقه" checked={active === null}
          onChange={() => onActive(null)} />بدون طبقه</label></li>
        {sorted.map((l) => (
          <li key={l.id}>
            <input type="radio" name="level" aria-label={`طبقه فعال: ${l.name}`} checked={active === l.id}
              onChange={() => onActive(l.id)} />
            <input className="name" aria-label="نام طبقه" key={l.name} defaultValue={l.name} maxLength={200}
              onBlur={(e) => {
                if (e.target.value !== l.name && !run({ type: "updateLevel", id: l.id, changes: { name: e.target.value } })) e.target.value = l.name;
              }} />
            <label>تراز <input className="elevation" aria-label="تراز طبقه (متر)" key={l.elevationMm} inputMode="decimal"
              defaultValue={metres(l.elevationMm)} onBlur={(e) => {
                const mm = toMm(e.target.value, true);
                if (mm === null) { reject("عدد نامعتبر است."); e.target.value = metres(l.elevationMm); return; }
                if (mm !== l.elevationMm && !run({ type: "updateLevel", id: l.id, changes: { elevationMm: mm } })) e.target.value = metres(l.elevationMm);
              }} /> m</label>
            <label><input type="checkbox" aria-label={`نمایش طبقه: ${l.name}`} checked={!hidden.has(l.id)}
              onChange={() => onToggle(l.id, "hidden")} />نمایش</label>
            <label><input type="checkbox" aria-label={`قفل طبقه: ${l.name}`} checked={locked.has(l.id)}
              onChange={() => onToggle(l.id, "locked")} />قفل</label>
            <button onClick={() => run({ type: "removeLevel", id: l.id })}>حذف طبقه</button>
          </li>
        ))}
      </ul>
      <button onClick={add}>طبقه جدید</button>
    </>
  );
}

export function Walls({ model, run, reject, selected, onSelect }: {
  model: BuildingModel; run: (c: Command) => boolean; reject: (message: string) => void;
  selected: string | null; onSelect: (id: string) => void;
}) {
  const size = (id: string, key: "thicknessMm" | "heightMm", current: number, input: HTMLInputElement) => {
    const mm = toMm(input.value, false);
    if (mm === null || mm <= 0) { reject("عدد نامعتبر است."); input.value = metres(current); return; }
    if (mm !== current && !run({ type: "updateWall", id, changes: { [key]: mm } })) input.value = metres(current);
  };
  return (
    <>
      <h2>دیوارها</h2>
      {model.elements.length === 0 && <p className="note">دیواری وجود ندارد. با ابزار «دیوار» روی طبقه فعال بکشید.</p>}
      <ul className="walls">
        {model.elements.map((w, i) => (
          <li key={w.id} className={selected === w.id ? "selected" : undefined} data-selected={selected === w.id}>
            <span role="button" tabIndex={0} aria-label={`انتخاب دیوار ${i + 1}`} onClick={() => onSelect(w.id)}
              onKeyDown={(e) => e.key === "Enter" && onSelect(w.id)}>دیوار {i + 1} — {metres(Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y))} m — {model.levels.find((l) => l.id === w.levelId)?.name}
              {w.approval === "approved" ? " — تاییدشده" : " — تاییدنشده"}</span>
            <label>ضخامت <input className="elevation" aria-label="ضخامت دیوار (متر)" key={`t${w.thicknessMm}`} inputMode="decimal"
              disabled={w.approval === "approved"} defaultValue={metres(w.thicknessMm)}
              onBlur={(e) => size(w.id, "thicknessMm", w.thicknessMm, e.target)} /> m</label>
            <label>ارتفاع <input className="elevation" aria-label="ارتفاع دیوار (متر)" key={`h${w.heightMm}`} inputMode="decimal"
              disabled={w.approval === "approved"} defaultValue={metres(w.heightMm)}
              onBlur={(e) => size(w.id, "heightMm", w.heightMm, e.target)} /> m</label>
            <button onClick={() => run({ type: "removeWall", id: w.id })}>حذف دیوار</button>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Doors and windows: listed with the wall they are in; size, position, hinge and swing are edited here. */
export function Openings({ model, run, reject, selected, onSelect }: {
  model: BuildingModel; run: (c: Command) => boolean; reject: (message: string) => void;
  selected: ReadonlySet<string>; onSelect: (id: string, additive: boolean) => void;
}) {
  const number = (id: string, key: "offsetMm" | "widthMm" | "heightMm" | "sillMm", current: number, input: HTMLInputElement) => {
    const mm = toMm(input.value, false);
    if (mm === null || (key !== "offsetMm" && key !== "sillMm" && mm <= 0)) { reject("عدد نامعتبر است."); input.value = metres(current); return; }
    if (mm !== current && !run({ type: "updateOpening", id, changes: { [key]: mm } })) input.value = metres(current);
  };
  const field = (o: (typeof model.openings)[number], key: "offsetMm" | "widthMm" | "heightMm" | "sillMm", label: string) => (
    <label>{label} <input className="elevation" aria-label={`${label} ${o.type === "door" ? "در" : "پنجره"} (متر)`} key={`${key}${o[key]}`} inputMode="decimal"
      defaultValue={metres(o[key])} onBlur={(e) => number(o.id, key, o[key], e.target)} /> m</label>
  );
  const wallNumber = (wallId: string) => model.elements.findIndex((w) => w.id === wallId) + 1;
  return (
    <>
      <h2>درها و پنجره‌ها</h2>
      {model.openings.length === 0 && <p className="note">بازشویی وجود ندارد. با ابزار «در» یا «پنجره» روی یک دیوار کلیک کنید.</p>}
      {selected.size > 1 && (
        <p className="note">{selected.size} بازشو انتخاب شده است.{" "}
          <button onClick={() => run({ type: "removeOpenings", ids: [...selected] })}>حذف انتخاب‌شده‌ها ({selected.size})</button></p>
      )}
      <ul className="openings">
        {model.openings.map((o, i) => (
          <li key={o.id} data-testid="opening-row" className={selected.has(o.id) ? "selected" : undefined} onClick={(e) => onSelect(o.id, e.shiftKey || e.ctrlKey || e.metaKey)}>
            <span>{o.type === "door" ? "در" : "پنجره"} {i + 1} — روی دیوار {wallNumber(o.wallId)}</span>
            {field(o, "offsetMm", "فاصله از ابتدای دیوار")}
            {field(o, "widthMm", "عرض")}
            {field(o, "heightMm", "ارتفاع")}
            {o.type === "window" && field(o, "sillMm", "ارتفاع کف")}
            {o.type === "door" && (
              <>
                <label>لولا <select aria-label={`لولای در ${i + 1}`} value={o.hinge}
                  onChange={(e) => run({ type: "updateOpening", id: o.id, changes: { hinge: e.target.value as "start" | "end" } })}>
                  <option value="start">ابتدا</option><option value="end">انتها</option></select></label>
                <label>سمت بازشدن <select aria-label={`سمت بازشدن در ${i + 1}`} value={o.swing}
                  onChange={(e) => run({ type: "updateOpening", id: o.id, changes: { swing: e.target.value as "left" | "right" } })}>
                  <option value="left">چپ دیوار</option><option value="right">راست دیوار</option></select></label>
              </>
            )}
            <button onClick={() => run({ type: "removeOpening", id: o.id })}>حذف {o.type === "door" ? "در" : "پنجره"}</button>
          </li>
        ))}
      </ul>
    </>
  );
}

export function Properties({ model, selection, run, reject }: {
  model: BuildingModel; selection: string[]; run: (c: Command) => void; reject: (message: string) => void;
}) {
  const selected = model.drawings.filter((d) => selection.includes(d.id));
  const one = selected.length === 1 ? selected[0]! : null;
  const change = (id: string, edit: DrawingEdit) => run({ type: "edit", id, edit });
  /** Applies a number typed in metres, or explains that it is not one. */
  const length = (id: string, key: "heightMm" | "offsetMm" | "radiusMm", text: string, signed = false) => {
    const mm = toMm(text, signed);
    if (mm === null) return reject("عدد نامعتبر است.");
    change(id, { [key]: mm });
  };
  return (
    <>
      <h2>مشخصات</h2>
      <p>اجزا: {model.drawings.length} — انتخاب‌شده: {selected.length}</p>
      {selected.length > 0 && model.levels.length > 0 && (() => {
        const used = new Set(selected.map((d) => d.levelId));
        const value = used.size === 1 ? [...used][0] ?? "" : "mixed";
        return (
          <label>طبقه{" "}
            <select aria-label="طبقه جزء" value={value} onChange={(e) =>
              run({ type: "setDrawingLevel", ids: selected.map((d) => d.id), levelId: e.target.value === "" ? null : e.target.value })}>
              {value === "mixed" && <option value="mixed" disabled>— متفاوت —</option>}
              <option value="">بدون طبقه</option>
              {model.levels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </label>
        );
      })()}
      {one && (
        <dl>
          <dt>نوع</dt><dd>{DRAWING_LABELS[one.type]}</dd>
          {(one.type === "circle" || one.type === "arc") && (
            <Edit label="شعاع" id="edit-radius" value={metres(one.radiusMm)} unit=" m"
              onCommit={(t) => length(one.id, "radiusMm", t)} />
          )}
          {one.type === "arc" && (
            <><dt>زاویه‌ها</dt><dd>{one.startDeg.toFixed(1)}° → {one.endDeg.toFixed(1)}°</dd></>
          )}
          {one.type === "text" && (
            <>
              <Edit label="متن" id="edit-text" value={one.text} unit="" wide onCommit={(t) => change(one.id, { text: t })} />
              <Edit label="ارتفاع حروف" id="edit-height" value={metres(one.heightMm)} unit=" m"
                onCommit={(t) => length(one.id, "heightMm", t)} />
              <Edit label="چرخش" id="edit-rotation" value={String(one.rotationDeg)} unit="°"
                onCommit={(t) => {
                  const clean = normaliseNumberText(t);
                  /^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(clean) ? change(one.id, { rotationDeg: Number(clean) }) : reject("عدد نامعتبر است.");
                }} />
            </>
          )}
          {one.type === "dimension" && (
            <>
              <dt>مقدار</dt><dd>{metres(drawingLength({ ...one, offsetMm: 0 }))} m</dd>
              <Edit label="فاصله خط اندازه" id="edit-offset" value={metres(one.offsetMm)} unit=" m"
                onCommit={(t) => length(one.id, "offsetMm", t, true)} />
            </>
          )}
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
