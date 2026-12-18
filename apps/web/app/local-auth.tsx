"use client";

import { useState, type FormEvent } from "react";
import { api, message, writeToken } from "./session";

/** Desktop version: first-start activation (choose the user and password) and later sign-in. */
export function LocalAuth({ setupRequired, onSignedIn }: {
  setupRequired: boolean; onSignedIn: () => Promise<void>;
}) {
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const field = (key: string) => String(data.get(key) ?? "");
    if (setupRequired && field("password") !== field("again")) {
      return setStatus("رمز عبور و تکرار آن یکسان نیستند.");
    }
    setBusy(true);
    setStatus("");
    try {
      const session = setupRequired
        ? await api.localSetup(field("username"), field("password"), field("name").trim() || undefined)
        : await api.localLogin(field("username"), field("password"));
      writeToken(session.access_token);
      await onSignedIn();
    } catch (error) {
      setStatus(message(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h2>{setupRequired ? "فعال‌سازی اولیه" : "ورود"}</h2>
      {setupRequired && (
        <p>برای شروع، نام کاربری و رمز عبور این رایانه را تعیین کنید. اطلاعات و پروژه‌ها فقط روی همین رایانه نگهداری می‌شوند.</p>
      )}
      <form key={String(setupRequired)} onSubmit={(e) => void submit(e)}>
        <label>نام کاربری<input name="username" required dir="ltr" autoComplete="username"
          minLength={3} maxLength={32} autoFocus /></label>
        {setupRequired && <label>نام نمایشی (اختیاری)<input name="name" maxLength={100} /></label>}
        <label>رمز عبور
          <input name="password" type="password" required dir="ltr" maxLength={200}
            autoComplete={setupRequired ? "new-password" : "current-password"}
            minLength={setupRequired ? 8 : undefined} />
        </label>
        {setupRequired && (
          <label>تکرار رمز عبور
            <input name="again" type="password" required dir="ltr" maxLength={200} autoComplete="new-password" />
          </label>
        )}
        <button type="submit" disabled={busy}>{setupRequired ? "فعال‌سازی" : "ورود"}</button>
      </form>
      <p role="status">{status}</p>
      {setupRequired && (
        <p className="note">نام کاربری فقط شامل حروف انگلیسی، عدد، نقطه، خط تیره و زیرخط (۳ تا ۳۲ نویسه) و رمز دست‌کم ۸ نویسه باشد. بازیابی رمز فراموش‌شده در این نسخه وجود ندارد؛ آن را جایی امن نگه دارید.</p>
      )}
    </section>
  );
}
