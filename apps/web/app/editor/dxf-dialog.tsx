"use client";

import { useRef, useState } from "react";
import { ApiError, type BuildingModel, type DxfPreview } from "@smart-engineer/api-client";
import { api } from "../session";
import { DXF_NOTES, DXF_UNITS, dxfErrorText } from "./labels";

const MAX_BYTES = 5 * 1024 * 1024;

/** Import in two steps: the server checks the file and reports, the user decides. Nothing is stored here. */
export function DxfDialog({ projectId, version, levels, onApply, onClose }: {
  projectId: string; version: number; levels: BuildingModel["levels"]; onApply: (model: BuildingModel) => void; onClose: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [units, setUnits] = useState("");
  const [level, setLevel] = useState("");
  const [needUnits, setNeedUnits] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<DxfPreview | null>(null);

  async function check() {
    if (!file || busy) return;
    if (file.size > MAX_BYTES) return setError(dxfErrorText("file_too_large"));
    if (needUnits && !units) return setError(dxfErrorText("units_required"));
    setBusy(true);
    setError("");
    try {
      const result = await api.previewDxf(projectId, await file.arrayBuffer(), units || undefined, level || undefined);
      if (result.base_version !== version) setError("پروژه روی سرور تغییر کرده است. پنجره را ببندید و پروژه را دوباره باز کنید.");
      else setPreview(result);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "network_error";
      if (code === "units_required") setNeedUnits(true);
      setError(dxfErrorText(code));
    } finally {
      setBusy(false);
    }
  }

  const report = preview?.report;
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="ورود DXF"
      onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="modal-body">
        <h2>ورود از فایل DXF</h2>
        {!report && (
          <>
            <label>فایل DXF متنی (حداکثر ۵ مگابایت)
              <input ref={input} type="file" accept=".dxf" aria-label="فایل DXF"
                onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError(""); }} />
            </label>
            <label>واحد فایل
              <select aria-label="واحد فایل" value={units} onChange={(e) => setUnits(e.target.value)}>
                <option value="">طبق فایل</option>
                {DXF_UNITS.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
              </select>
            </label>
            <p className="note">اگر واحد در فایل نوشته نشده باشد، حدس زده نمی‌شود و باید انتخاب شود.</p>
            <label>طبقهٔ مقصد
              <select aria-label="طبقهٔ مقصد" value={level} onChange={(e) => setLevel(e.target.value)}>
                <option value="">بدون طبقه</option>
                {levels.filter((l) => !l.hidden && !l.locked).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </label>
            <p className="note">DXF طبقهٔ ساختمان ندارد؛ اجزای فایل روی همین طبقه گذاشته می‌شوند. محورهایی که همین برنامه نوشته باشد (لایهٔ SE-AXES) به‌صورت محور برمی‌گردند.</p>
          </>
        )}
        {report && (
          <div aria-label="گزارش ورود">
            <p>{report.imported} جزء آماده افزودن است (واحد: {DXF_UNITS.find(([k]) => k === report.units)?.[1]}،
              {report.units_source === "file" ? " از فایل" : " انتخاب شما"}).</p>
            <p dir="ltr" className="note">
              {report.bounds_mm.map((v) => (v / 1000).toFixed(3)).join("  ")} m
            </p>
            {report.axes_added > 0 && <p>محور تازه: {report.axes_added}</p>}
            {report.layers_added.length > 0 && <p>لایه‌های تازه: {report.layers_added.join("، ")}</p>}
            {Object.keys(report.notes).length > 0 && (
              <ul>{Object.entries(report.notes).map(([key, n]) => (
                <li key={key}>{DXF_NOTES[key] ?? key}: {String(n)}</li>))}</ul>
            )}
            {Object.keys(report.skipped).length > 0 && (
              <>
                <p>وارد نشد:</p>
                <ul>{Object.entries(report.skipped).map(([key, n]) => (
                  <li key={key}><span dir="ltr">{key}</span><span>{String(n)}</span></li>))}</ul>
              </>
            )}
            <p className="note">پس از افزودن، تغییر را بررسی کنید و ذخیره کنید. واگرد هم کار می‌کند.</p>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        <p className="actions">
          {report
            ? <button onClick={() => { onApply(preview!.model); onClose(); }}>افزودن به پروژه</button>
            : <button disabled={!file || busy} onClick={() => void check()}>{busy ? "در حال بررسی" : "بررسی فایل"}</button>}
          <button onClick={onClose}>انصراف</button>
        </p>
      </div>
    </div>
  );
}
