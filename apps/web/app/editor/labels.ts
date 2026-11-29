import type { ToolName, SnapKind } from "@smart-engineer/cad-engine";

export const TOOLS: [ToolName, string][] = [
  ["select", "انتخاب"], ["pan", "جابه‌جایی نما"], ["line", "خط"], ["polyline", "چندخطی"],
  ["rectangle", "مستطیل"], ["circle", "دایره"], ["site", "زمین"], ["move", "انتقال"], ["copy", "کپی"],
];

export const HINTS: Record<ToolName, string> = {
  select: "روی یک جزء کلیک کنید. با Shift چند جزء انتخاب می‌شود.",
  pan: "برای جابه‌جایی نما بکشید.",
  line: "نقطه شروع و پایان را مشخص کنید. Esc برای پایان.",
  polyline: "نقاط را مشخص کنید. Enter برای پایان، کلیک روی نقطه اول برای بستن.",
  rectangle: "دو گوشه روبه‌رو را مشخص کنید.",
  circle: "مرکز و سپس نقطه‌ای روی دایره (یا شعاع) را بدهید.",
  site: "رأس‌های زمین را به ترتیب بدهید و Enter بزنید.",
  move: "نقطه مبنا و مقصد را مشخص کنید.",
  copy: "نقطه مبنا و مقصد را مشخص کنید.",
};

export const SNAP_LABELS: Record<SnapKind, string> = {
  endpoint: "سر خط", midpoint: "وسط", center: "مرکز", quadrant: "ربع دایره", grid: "شبکه", free: "",
};

export const DRAWING_LABELS = { line: "خط", polyline: "چندخطی", circle: "دایره" } as const;

const ERRORS: Record<string, string> = {
  nothing_selected: "ابتدا اجزا را انتخاب کنید.",
  layer_locked: "لایه قفل است.",
  drawing_locked: "جزء قفل است.",
  invalid_drawing_coordinate: "مختصات خارج از محدوده مجاز است.",
  degenerate_drawing: "هندسه صفر یا ناقص است.",
  last_layer: "حداقل یک لایه لازم است.",
  layer_not_empty: "لایه خالی نیست.",
  site_self_intersection: "مرز زمین خودش را قطع می‌کند.",
  site_zero_area: "مساحت زمین صفر است.",
  site_duplicate_point: "رأس تکراری در مرز زمین وجود دارد.",
  site_invalid_coordinate: "مختصات زمین خارج از محدوده است.",
  too_many_drawings: "تعداد اجزا از حد مجاز بیشتر است.",
};
export const errorText = (code: string) => ERRORS[code] ?? `عملیات انجام نشد (${code})`;

export const metres = (mm: number, digits = 3) => (mm / 1000).toFixed(digits);
