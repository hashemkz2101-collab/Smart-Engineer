"use client";

import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type { BuildingModel } from "@smart-engineer/api-client";
import { PAPER_SIZES, PRINT_SCALES, buildSheet, type PaperName } from "@smart-engineer/cad-engine";
import { SheetSvg } from "./sheet-svg";

/** Print settings and a live preview. Printing uses the browser; "save as PDF" is a destination there. */
export function PrintDialog({ model, title, onClose }: { model: BuildingModel; title: string; onClose: () => void }) {
  const [paper, setPaper] = useState<PaperName>("A3");
  const [landscape, setLandscape] = useState(true);
  const [scale, setScale] = useState<string>("auto");
  const [colour, setColour] = useState<"colour" | "mono">("colour");
  const [heading, setHeading] = useState(title);
  const dateText = useMemo(() => new Date().toLocaleDateString("fa-IR"), []);

  const sheet = useMemo(() => buildSheet(model, {
    paper, landscape, scale: scale === "auto" ? "auto" : Number(scale), colour, title: heading, dateText, scaleLabel: "مقیاس",
  }), [model, paper, landscape, scale, colour, heading, dateText]);

  const empty = sheet.extentMm.width === 0 && sheet.extentMm.height === 0;
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="چاپ و PDF"
      onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="modal-body print-body">
        <h2>چاپ و PDF</h2>
        <label>اندازه کاغذ
          <select aria-label="اندازه کاغذ" value={paper} onChange={(e) => setPaper(e.target.value as PaperName)}>
            {(Object.keys(PAPER_SIZES) as PaperName[]).map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
        <label>جهت کاغذ
          <select aria-label="جهت کاغذ" value={landscape ? "l" : "p"} onChange={(e) => setLandscape(e.target.value === "l")}>
            <option value="l">افقی</option>
            <option value="p">عمودی</option>
          </select>
        </label>
        <label>مقیاس
          <select aria-label="مقیاس چاپ" value={scale} onChange={(e) => setScale(e.target.value)}>
            <option value="auto">خودکار (کوچک‌ترین مقیاسی که جا شود)</option>
            {PRINT_SCALES.map((n) => <option key={n} value={n}>1:{n}</option>)}
          </select>
        </label>
        <label>رنگ
          <select aria-label="رنگ چاپ" value={colour} onChange={(e) => setColour(e.target.value as "colour" | "mono")}>
            <option value="colour">رنگ لایه‌ها</option>
            <option value="mono">سیاه و سفید</option>
          </select>
        </label>
        <label>عنوان برگه
          <input aria-label="عنوان برگه" value={heading} maxLength={80} onChange={(e) => setHeading(e.target.value)} />
        </label>
        <p className="note" data-testid="sheet-info">مقیاس این برگه: 1:{sheet.scale}</p>
        {empty && <p role="alert">چیزی برای چاپ وجود ندارد (جزء یا محور نمایان نیست).</p>}
        {!sheet.fits && (
          <p role="alert">در این مقیاس روی این کاغذ جا نمی‌شود.{" "}
            {sheet.requiredScale ? `حداقل مقیاس لازم: 1:${sheet.requiredScale}` : "کاغذ بزرگ‌تر انتخاب کنید."}</p>
        )}
        <div className="sheet-preview"><SheetSvg sheet={sheet} /></div>
        <div className="actions">
          <button disabled={!sheet.fits || empty} onClick={() => window.print()}>چاپ / ذخیره PDF</button>
          <button onClick={onClose}>بستن</button>
        </div>
      </div>
      {createPortal(
        <div className="print-portal" id="print-root">
          <style>{`@media print { @page { size: ${sheet.widthMm}mm ${sheet.heightMm}mm; margin: 0 } }`}</style>
          <SheetSvg sheet={sheet} exact />
        </div>, document.body)}
    </div>
  );
}
