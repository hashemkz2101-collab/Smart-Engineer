"use client";

import { useEffect, useState, type FormEvent } from "react";
import { localEmail } from "@smart-engineer/api-client";
import { api, message, writeToken } from "./session";

type Mode = "login" | "register" | "forgot" | "reset";
const TITLES: Record<Mode, string> = {
  login: "ورود", register: "ثبت‌نام", forgot: "بازیابی حساب", reset: "تعیین رمز جدید",
};

/** First start of the Windows edition: creates the one local account, then signs in. */
export function SetupForm({ onDone }: { onDone: () => Promise<void> }) {
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const field = (key: string) => String(data.get(key) ?? "");
    if (field("password") !== field("again")) return setStatus("رمز و تکرار آن یکسان نیست.");
    setBusy(true);
    setStatus("");
    try {
      await api.setup(field("username"), field("password"), field("name"));
      writeToken((await api.login(localEmail(field("username")), field("password"))).access_token);
      await onDone();
    } catch (error) {
      setStatus(message(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h2>فعال‌سازی اولیه</h2>
      <p>برای شروع، نام کاربری و رمز عبور خود را تعیین کنید. اطلاعات فقط روی همین رایانه ذخیره می‌شود.</p>
      <form onSubmit={(e) => void submit(e)}>
        <label>نام کاربری (حروف انگلیسی، عدد، نقطه، خط)
          <input name="username" required dir="ltr" minLength={3} maxLength={32}
            pattern="[A-Za-z0-9_.\-]{3,32}" autoComplete="username" />
        </label>
        <label>نام نمایشی (اختیاری)<input name="name" maxLength={100} /></label>
        <label>رمز عبور (حداقل ۱۰ نویسه)
          <input name="password" type="password" required dir="ltr" minLength={10} maxLength={200}
            autoComplete="new-password" />
        </label>
        <label>تکرار رمز عبور
          <input name="again" type="password" required dir="ltr" minLength={10} maxLength={200}
            autoComplete="new-password" />
        </label>
        <button type="submit" disabled={busy}>فعال‌سازی</button>
      </form>
      <p role="status">{status}</p>
      <p className="note">رمز بازیابی ندارد؛ آن را جایی امن نگه دارید.</p>
    </section>
  );
}

export function AuthForms({ onSignedIn, desktop = false }: {
  onSignedIn: () => Promise<void>; desktop?: boolean;
}) {
  const [mode, setMode] = useState<Mode>("login");
  const [resetToken, setResetToken] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const token = new URLSearchParams(window.location.hash.slice(1)).get("token");
    if (token) {
      setResetToken(token);
      setMode("reset");
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  function change(next: Mode) { setMode(next); setStatus(""); }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const field = (key: string) => String(data.get(key) ?? "");
    setBusy(true);
    setStatus("");
    try {
      if (mode === "forgot") {
        await api.requestPasswordReset(field("email"));
        setStatus("اگر حسابی با این ایمیل وجود داشته باشد، پیوند بازیابی ارسال می‌شود.");
      } else if (mode === "reset") {
        await api.confirmPasswordReset(resetToken, field("password"));
        setMode("login");
        setStatus("رمز تغییر کرد. وارد شوید.");
      } else {
        if (mode === "register") await api.register(field("email"), field("password"), field("name"));
        const login = desktop ? localEmail(field("username")) : field("email");
        writeToken((await api.login(login, field("password"))).access_token);
        await onSignedIn();
      }
    } catch (error) {
      setStatus(message(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h2>{TITLES[mode]}</h2>
      <form key={mode} onSubmit={(e) => void submit(e)}>
        {mode === "register" && <label>نام<input name="name" required maxLength={100} /></label>}
        {mode !== "reset" && desktop && (
          <label>نام کاربری<input name="username" required dir="ltr" autoComplete="username" /></label>
        )}
        {mode !== "reset" && !desktop && (
          <label>ایمیل<input name="email" type="email" required dir="ltr" /></label>
        )}
        {mode !== "forgot" && (
          <label>رمز عبور
            <input name="password" type="password" required dir="ltr" maxLength={200}
              minLength={mode === "login" ? undefined : 10} />
          </label>
        )}
        <button type="submit" disabled={busy}>{TITLES[mode]}</button>
      </form>
      <p role="status">{status}</p>
      <p>
        {mode !== "login" && <button onClick={() => change("login")}>بازگشت به ورود</button>}
        {mode === "login" && (
          <>
            {!desktop && (
              <>
                <button onClick={() => change("register")}>ساخت حساب</button>{" "}
                <button onClick={() => change("forgot")}>رمز را فراموش کرده‌ام</button>
              </>
            )}
          </>
        )}
      </p>
    </section>
  );
}
