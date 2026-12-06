import type { Sheet } from "@smart-engineer/cad-engine";

/** One printed sheet as SVG; one user unit is one millimetre of paper, so the printed size is exact. */
export function SheetSvg({ sheet, exact }: { sheet: Sheet; exact?: boolean }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${sheet.widthMm} ${sheet.heightMm}`}
      {...(exact ? { width: `${sheet.widthMm}mm`, height: `${sheet.heightMm}mm` } : { width: "100%" })}
      data-testid={exact ? "sheet-print" : "sheet-preview"} data-scale={sheet.scale}
      fontFamily="Vazirmatn, Tahoma, Arial, sans-serif">
      <rect width={sheet.widthMm} height={sheet.heightMm} fill="#ffffff" />
      {sheet.items.map((item, i) => item.kind === "path" ? (
        <path key={i} d={item.d} fill="none" stroke={item.colour} strokeWidth={item.widthMm}
          strokeLinejoin="round" strokeLinecap="round" {...(item.dash ? { strokeDasharray: item.dash.join(" ") } : {})} />
      ) : (
        <text key={i} x={item.x} y={item.y} fontSize={item.sizeMm} fill={item.colour} textAnchor={item.anchor}
          transform={item.rotationDeg ? `rotate(${item.rotationDeg} ${item.x} ${item.y})` : undefined}>{item.text}</text>
      ))}
    </svg>
  );
}
