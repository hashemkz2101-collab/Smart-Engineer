import { ApiError, createClient } from "@smart-engineer/api-client";

const baseUrl = process.env.NEXT_PUBLIC_API_URL ?? "";
export const configured = baseUrl !== "";
/** Desktop (Windows) build: one local user, created at first start. */
export const localMode = process.env.NEXT_PUBLIC_LOCAL_MODE === "1";

const KEY = "se.session";
let memory: string | null = null; // used when browser storage is unavailable

export function readToken(): string | null {
  try { return window.localStorage.getItem(KEY) ?? memory; } catch { return memory; }
}

export function writeToken(token: string | null): void {
  memory = token;
  try {
    if (token) window.localStorage.setItem(KEY, token);
    else window.localStorage.removeItem(KEY);
  } catch { /* the session then lasts until the page is closed */ }
}

export const api = createClient({ baseUrl, getToken: readToken });

const MESSAGES: Record<string, string> = {
  invalid_credentials: "ایمیل یا رمز نادرست است.",
  email_already_registered: "این ایمیل قبلاً ثبت شده است.",
  too_many_attempts: "تعداد تلاش‌ها زیاد است. بعداً دوباره امتحان کنید.",
  invalid_input: "اطلاعات واردشده معتبر نیست.",
  email_not_configured: "ارسال ایمیل روی سرور تنظیم نشده است.",
  invalid_or_expired_token: "پیوند بازیابی نامعتبر یا منقضی است.",
  already_set_up: "فعال‌سازی قبلاً انجام شده است. وارد شوید.",
  disabled_in_local_mode: "ثبت‌نام در این نسخه وجود ندارد.",
  network_error: "ارتباط با سرور برقرار نشد.",
};

export function message(error: unknown): string {
  return (error instanceof ApiError && MESSAGES[error.code]) || "خطایی رخ داد.";
}
