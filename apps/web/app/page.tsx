"use client";

import { useEffect, useState } from "react";
import { ApiError } from "@smart-engineer/api-client";
import { api, configured, readToken, writeToken } from "./session";
import { AuthForms } from "./auth-forms";
import { Projects } from "./projects";

export default function Home() {
  // undefined: still checking the stored session
  const [name, setName] = useState<string | null | undefined>(undefined);
  const [offline, setOffline] = useState(false);

  async function refresh() {
    setOffline(false);
    if (!readToken()) return setName(null);
    try {
      setName((await api.me()).display_name);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        writeToken(null);
        setName(null);
      } else {
        setOffline(true); // keep the session; the server may be temporarily unreachable
      }
    }
  }

  useEffect(() => { void refresh(); }, []);

  async function signOut() {
    try { await api.logout(); } catch { /* the local session is removed either way */ }
    writeToken(null);
    setName(null);
  }

  return (
    <main>
      <h1>Smart Engineer</h1>
      <p className="note">نسخه در حال توسعه. محیط CAD هنوز ساخته نشده است.</p>
      {!configured ? <p role="alert">آدرس سرور تنظیم نشده است.</p>
        : offline ? (
          <p role="alert">ارتباط با سرور برقرار نشد. <button onClick={() => void refresh()}>تلاش دوباره</button></p>
        )
        : name === undefined ? <p>در حال بارگذاری…</p>
        : name === null ? <AuthForms onSignedIn={refresh} />
        : (
          <>
            <p>کاربر: <strong>{name}</strong> <button onClick={() => void signOut()}>خروج</button></p>
            <Projects onSessionLost={refresh} />
          </>
        )}
    </main>
  );
}
