import { normaliseNumberText, type Field, type ToolName, type SnapKind } from "@smart-engineer/cad-engine";

export const TOOL_GROUPS: [string, [ToolName, string][]][] = [
  ["ابزارها", [
    ["select", "انتخاب"], ["pan", "جابه‌جایی نما"], ["line", "خط"], ["polyline", "چندخطی"],
    ["rectangle", "مستطیل"], ["circle", "دایره"], ["arc", "کمان سه‌نقطه"], ["arcCenter", "کمان از مرکز"],
    ["curve", "منحنی"], ["site", "زمین"], ["text", "متن"], ["dimension", "اندازه‌گذاری"], ["axis", "محور"], ["wall", "دیوار"], ["door", "در"], ["window", "پنجره"],
  ]],
  ["اصلاح", [
    ["move", "انتقال"], ["copy", "کپی"], ["rotate", "چرخش"], ["scale", "مقیاس"], ["offset", "آفست"],
    ["trim", "برش"], ["extend", "امتداد"], ["fillet", "گرد کردن گوشه"], ["chamfer", "پخ"],
  ]],
];

export const HINTS: Record<ToolName, string> = {
  select: "روی یک جزء کلیک کنید. با Shift چند جزء انتخاب می‌شود.",
  pan: "برای جابه‌جایی نما بکشید.",
  line: "نقطه شروع و پایان را مشخص کنید یا طول و زاویه را تایپ کنید (Tab بین کادرها). Esc برای پایان.",
  polyline: "نقاط را مشخص کنید. Enter برای پایان، کلیک روی نقطه اول برای بستن.",
  rectangle: "گوشه اول را بدهید، سپس گوشه دوم یا عرض و ارتفاع.",
  circle: "مرکز را بدهید، سپس نقطه‌ای روی دایره یا شعاع / قطر.",
  arc: "نقطه شروع، نقطه‌ای روی کمان و نقطه پایان را بدهید.",
  arcCenter: "مرکز، نقطه شروع (یا شعاع و زاویه) و پایان (یا زاویه کمان؛ منفی یعنی ساعتگرد).",
  curve: "نقاط منحنی را بدهید. Enter برای پایان، کلیک روی نقطه اول برای بستن.",
  site: "رأس‌های زمین را به ترتیب بدهید و Enter بزنید.",
  text: "متن و ارتفاع حروف را در کادر بنویسید، سپس نقطه گوشه پایین-چپ متن را مشخص کنید.",
  wall: "ابتدا و انتهای دیوار را بدهید (طول و زاویه هم قابل تایپ است)؛ دیوارها پشت‌سرهم ادامه می‌یابند. روی طبقه فعال ساخته می‌شود و تاییدنشده است. Esc برای پایان.",
  door: "روی دیوار کلیک کنید: در به مرکز کلیک گذاشته می‌شود و سمت بازشدن همان سمتی است که کلیک کرده‌اید. لولا و اندازه را بعداً در پنل «درها و پنجره‌ها» عوض کنید.",
  window: "روی دیوار کلیک کنید: پنجره به مرکز کلیک گذاشته می‌شود. اندازه و ارتفاع کف را در کادرهای ابزار یا بعداً در پنل «درها و پنجره‌ها» تنظیم کنید.",
  axis: "ابتدا و انتهای محور را بدهید (طول و زاویه هم قابل تایپ است). نام را می‌توانید بنویسید؛ در غیر این صورت خودکار می‌شود: محور افقی حرف و عمودی عدد.",
  dimension: "نقطه شروع و پایان را بدهید، سپس نقطه‌ای که خط اندازه از آن می‌گذرد (یا فاصله؛ منفی یعنی سمت راست).",
  move: "اجزا را انتخاب کنید؛ نقطه مبنا و مقصد را مشخص کنید.",
  copy: "اجزا را انتخاب کنید؛ نقطه مبنا و مقصد را مشخص کنید.",
  rotate: "اجزا را انتخاب کنید؛ مرکز چرخش را بدهید و زاویه را تایپ کنید (یا نقطه مرجع و جهت جدید).",
  scale: "اجزا را انتخاب کنید؛ نقطه مبنا را بدهید و ضریب را تایپ کنید (یا نقطه مرجع و فاصله جدید).",
  offset: "فاصله را وارد کنید، روی جزء و سپس در سمت مورد نظر کلیک کنید.",
  trim: "روی قسمتی که باید حذف شود کلیک کنید.",
  extend: "نزدیک سری که باید امتداد یابد کلیک کنید.",
  fillet: "شعاع را وارد کنید و روی بخشِ باقی‌ماندنیِ دو ضلع کلیک کنید.",
  chamfer: "دو فاصله پخ را وارد کنید و روی بخشِ باقی‌ماندنیِ دو ضلع کلیک کنید.",
};

export const FIELD_LABELS: Record<Field | Param, string> = {
  x: "X", y: "Y", length: "طول", angle: "زاویه", width: "عرض", height: "ارتفاع", radius: "شعاع",
  diameter: "قطر", sweep: "زاویه کمان", factor: "ضریب",
  offset: "فاصله خط اندازه", axisLabel: "نام محور", wallThickness: "ضخامت دیوار", wallHeight: "ارتفاع دیوار",
  doorWidth: "عرض در", doorHeight: "ارتفاع در", windowWidth: "عرض پنجره", windowHeight: "ارتفاع پنجره", windowSill: "ارتفاع کف پنجره", text: "متن", textHeight: "ارتفاع حروف",
  distance: "فاصله", filletRadius: "شعاع گوشه", chamferFirst: "فاصله اول", chamferSecond: "فاصله دوم",
};

/** Values of the object tools; they stay until the user changes them. */
export type Param = "distance" | "filletRadius" | "chamferFirst" | "chamferSecond" | "text" | "textHeight" | "axisLabel" | "wallThickness" | "wallHeight"
  | "doorWidth" | "doorHeight" | "windowWidth" | "windowHeight" | "windowSill";
export const TOOL_PARAMS: Partial<Record<ToolName, Param[]>> = {
  text: ["text", "textHeight"], axis: ["axisLabel"], wall: ["wallThickness", "wallHeight"],
  door: ["doorWidth", "doorHeight"], window: ["windowWidth", "windowHeight", "windowSill"], offset: ["distance"], fillet: ["filletRadius"], chamfer: ["chamferFirst", "chamferSecond"],
};

export const SNAP_LABELS: Record<SnapKind, string> = {
  intersection: "تقاطع", endpoint: "سر خط", midpoint: "وسط", center: "مرکز", quadrant: "ربع دایره", grid: "شبکه", free: "",
};

export const DRAWING_LABELS = { line: "خط", polyline: "چندخطی", circle: "دایره", arc: "کمان", curve: "منحنی", text: "متن", dimension: "اندازه‌گذاری" } as const;

const ERRORS: Record<string, string> = {
  nothing_selected: "ابتدا اجزا را انتخاب کنید.",
  layer_locked: "لایه قفل است.",
  drawing_locked: "جزء قفل است.",
  invalid_drawing_coordinate: "مختصات خارج از محدوده مجاز است.",
  degenerate_drawing: "هندسه صفر یا ناقص است.",
  last_layer: "حداقل یک لایه لازم است.",
  layer_not_empty: "لایه خالی نیست.",
  unknown_level: "طبقه پیدا نشد.",
  level_not_empty: "طبقه خالی نیست؛ ابتدا اجزای آن را به طبقه دیگر ببرید.",
  duplicate_level_name: "نام طبقه تکراری است.",
  invalid_level_name: "نام طبقه باید بین ۱ تا ۲۰۰ نویسه باشد.",
  invalid_elevation: "تراز طبقه خارج از محدوده مجاز است.",
  too_many_levels: "تعداد طبقه‌ها از حد مجاز بیشتر می‌شود.",
  site_self_intersection: "مرز زمین خودش را قطع می‌کند.",
  site_zero_area: "مساحت زمین صفر است.",
  site_duplicate_point: "رأس تکراری در مرز زمین وجود دارد.",
  site_invalid_coordinate: "مختصات زمین خارج از محدوده است.",
  too_many_drawings: "تعداد اجزا از حد مجاز بیشتر است.",
  unknown_axis: "محور مورد نظر دیگر وجود ندارد.",
  unknown_wall: "دیوار مورد نظر دیگر وجود ندارد.",
  wall_approved: "دیوار تاییدشده را نمی‌توان ویرایش کرد.",
  unknown_opening: "در یا پنجرهٔ مورد نظر دیگر وجود ندارد.",
  invalid_opening: "اندازه یا جای در/پنجره روی این دیوار نمی‌گنجد (طول یا ارتفاع دیوار را بررسی کنید).",
  overlapping_openings: "این در/پنجره با بازشوی دیگری روی همین دیوار هم‌پوشانی دارد.",
  opening_exceeds_wall: "ارتفاع جدید دیوار از ارتفاع یکی از درها یا پنجره‌های آن کمتر است.",
  too_many_openings: "تعداد درها و پنجره‌ها از حد مجاز بیشتر است.",
  zero_length_wall: "طول دیوار صفر است.",
  invalid_wall_size: "ضخامت یا ارتفاع دیوار نامعتبر است.",
  too_many_elements: "تعداد دیوارها از حد مجاز بیشتر است.",
  approval_not_allowed: "دیوار تازه باید تاییدنشده باشد.",
  invalid_axis: "محور نامعتبر است (نام خالی یا بیش از ۲۰ نویسه، یا طول صفر).",
  too_many_axes: "تعداد محورها از حد مجاز بیشتر است.",
  duplicate_axis_label: "نام محور تکراری است.",
  unknown_drawing: "جزء مورد نظر دیگر وجود ندارد.",
  unsupported_object: "این ابزار روی این نوع جزء کار نمی‌کند.",
  no_intersection: "مرز متقاطعی پیدا نشد.",
  invalid_distance: "مقدار فاصله یا شعاع نامعتبر است.",
  offset_too_large: "فاصله آفست برای این شکل زیاد است.",
  pick_a_side: "روی یکی از دو سمت جزء کلیک کنید.",
  pick_two_edges: "دو ضلع متفاوت را انتخاب کنید.",
  explode_needed: "فقط بین دو خط، یا دو ضلع مجاور یک چندخطی ممکن است.",
  parallel_lines: "دو ضلع موازی هستند.",
  corner_too_large: "اندازه برای این گوشه زیاد است.",
  edges_not_adjacent: "دو ضلع باید مجاور باشند.",
};
export const DXF_ERRORS: Record<string, string> = {
  units_required: "واحد در فایل مشخص نیست. واحد را انتخاب کنید.",
  unknown_units: "واحد انتخاب‌شده شناخته‌شده نیست.",
  empty_file: "فایل خالی است.",
  file_too_large: "فایل بزرگ‌تر از ۵ مگابایت است.",
  invalid_dxf: "فایل DXF خوانده نشد.",
  binary_dxf_not_supported: "DXF دودویی پشتیبانی نمی‌شود؛ آن را به‌صورت متنی ذخیره کنید.",
  too_many_entities: "فایل بیش از حد پیچیده است.",
  too_complex: "فایل بیش از حد پیچیده است.",
  too_many_drawings: "تعداد اجزا از حد مجاز بیشتر می‌شود.",
  too_many_layers: "تعداد لایه‌ها از حد مجاز بیشتر می‌شود.",
  nothing_to_import: "چیزی که قابل ورود باشد در فایل نبود.",
  unknown_level: "طبقهٔ انتخاب‌شده در پروژه نیست.",
  level_hidden: "طبقهٔ انتخاب‌شده پنهان است؛ ابتدا آن را نمایش دهید.",
  level_locked: "طبقهٔ انتخاب‌شده قفل است؛ ابتدا قفل را بردارید.",
  invalid_result: "نتیجه ورود با مدل پروژه سازگار نیست.",
  version_conflict: "نسخه جدیدتری روی سرور هست.",
  draft_not_found: "پیش‌نویسی پیدا نشد.",
  project_not_found: "پروژه پیدا نشد.",
  not_authenticated: "نشست منقضی شده است.",
  network_error: "ارتباط با سرور برقرار نشد.",
};
export const dxfErrorText = (code: string) => DXF_ERRORS[code] ?? `عملیات انجام نشد (${code})`;
export const DXF_NOTES: Record<string, string> = {
  coordinates_rounded_to_mm: "مختصات به میلی‌متر گرد شد",
  "3d_geometry_flattened": "ارتفاع (Z) نادیده گرفته شد",
  curves_approximated: "منحنی‌ها تقریبی وارد شدند",
  polylines_with_arcs_split: "چندخطی‌های دارای کمان به خط و کمان تقسیم شدند",
  long_paths_split: "مسیرهای طولانی تقسیم شدند",
  very_large_radius_as_line: "کمان با شعاع بسیار بزرگ خط شد",
  text_anchor_approximate: "متن‌های دارای تراز یا لنگر غیر از پایین‌چپ تقریبی جای‌گذاری شدند",
  text_truncated: "متن بلندتر از ۵۰۰ نویسه کوتاه شد",
};
export const DXF_UNITS: [string, string][] = [
  ["mm", "میلی‌متر"], ["cm", "سانتی‌متر"], ["dm", "دسی‌متر"], ["m", "متر"], ["in", "اینچ"], ["ft", "فوت"],
];
export const errorText = (code: string) => ERRORS[code] ?? `عملیات انجام نشد (${code})`;

/** A tool distance typed in metres (zero allowed), in millimetres. */
export function parameterMm(text: string): number | null {
  const clean = normaliseNumberText(text);
  return /^(\d+(\.\d*)?|\.\d+)$/.test(clean) ? Math.round(Number(clean) * 1000) : null;
}

export const metres = (mm: number, digits = 3) => (mm / 1000).toFixed(digits);
