import { ApiError, createClient } from "@smart-engineer/api-client";

declare global {
  interface Window { __SE_API_URL__?: string; __SE_BACKEND_ERROR__?: string }
}

/** In the Windows edition the application starts its own local server and tells the page where it
 * is (window.__SE_API_URL__); on the web the address is fixed at build time. */
function baseUrl(): string {
  return (typeof window !== "undefined" && window.__SE_API_URL__) || process.env.NEXT_PUBLIC_API_URL || "";
}
export const isDesktop = (): boolean => typeof window !== "undefined" && !!window.__SE_API_URL__;
export const isConfigured = (): boolean => baseUrl() !== "";
export const backendError = (): string | undefined =>
  typeof window === "undefined" ? undefined : window.__SE_BACKEND_ERROR__;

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
  already_set_up: "برنامه قبلاً فعال شده است. وارد شوید.",
  registration_closed: "ثبت‌نام در این نسخه بسته است.",
  email_already_registered: "این ایمیل قبلاً ثبت شده است.",
  too_many_attempts: "تعداد تلاش‌ها زیاد است. بعداً دوباره امتحان کنید.",
  invalid_input: "اطلاعات واردشده معتبر نیست.",
  email_not_configured: "ارسال ایمیل روی سرور تنظیم نشده است.",
  invalid_or_expired_token: "پیوند بازیابی نامعتبر یا منقضی است.",
  network_error: "ارتباط با سرور برقرار نشد.",
};

export function message(error: unknown): string {
  return (error instanceof ApiError && MESSAGES[error.code]) || "خطایی رخ داد.";
}
