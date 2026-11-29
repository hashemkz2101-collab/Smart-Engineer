"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api, message, writeToken } from "./session";

type Mode = "login" | "register" | "forgot" | "reset";
const TITLES: Record<Mode, string> = {
  login: "ورود", register: "ثبت‌نام", forgot: "بازیابی حساب", reset: "تعیین رمز جدید",
};

export function AuthForms({ onSignedIn }: { onSignedIn: () => Promise<void> }) {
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
        writeToken((await api.login(field("email"), field("password"))).access_token);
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
        {mode !== "reset" && <label>ایمیل<input name="email" type="email" required dir="ltr" /></label>}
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
            <button onClick={() => change("register")}>ساخت حساب</button>{" "}
            <button onClick={() => change("forgot")}>رمز را فراموش کرده‌ام</button>
          </>
        )}
      </p>
    </section>
  );
}
