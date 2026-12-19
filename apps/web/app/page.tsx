"use client";

import { useEffect, useState } from "react";
import { ApiError, type ProjectDetail } from "@smart-engineer/api-client";
import { api, backendError, isConfigured, isDesktop, readToken, writeToken } from "./session";
import { AuthForms, SetupForm } from "./auth-forms";
import { Projects } from "./projects";
import { Editor } from "./editor/editor";

export default function Home() {
  // undefined: still checking the stored session
  const [name, setName] = useState<string | null | undefined>(undefined);
  const [offline, setOffline] = useState(false);
  // decided in the browser: the page is built once, the server address is known only at run time
  const [env, setEnv] = useState<{ desktop: boolean; configured: boolean } | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [project, setProject] = useState<ProjectDetail | null>(null);

  async function refresh() {
    setOffline(false);
    if (isDesktop()) {
      try {
        const status = await api.setupStatus();
        setNeedsSetup(status.needs_setup);
        if (status.needs_setup) { writeToken(null); return setName(null); }
      } catch {
        return setOffline(true);
      }
    }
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

  useEffect(() => {
    setEnv({ desktop: isDesktop(), configured: isConfigured() });
    if (isConfigured()) void refresh();
  }, []);

  async function signOut() {
    try { await api.logout(); } catch { /* the local session is removed either way */ }
    writeToken(null);
    setName(null);
  }

  if (project) return <Editor key={project.id} project={project} onClose={() => setProject(null)} />;

  return (
    <main>
      <h1>Smart Engineer</h1>
      <p className="note">نسخه در حال توسعه. خروجی‌ها هنوز برای استفاده مهندسی تأیید نشده‌اند.</p>
      {env === null ? <p>در حال بارگذاری…</p>
        : !env.configured ? (
          <p role="alert">{backendError()
            ? `سرویس محلی برنامه شروع نشد. گزارش: ${backendError()}`
            : "آدرس سرور تنظیم نشده است."}</p>
        )
        : offline ? (
          <p role="alert">
            {env.desktop ? "سرویس محلی برنامه پاسخ نمی‌دهد." : "ارتباط با سرور برقرار نشد."}{" "}
            <button onClick={() => void refresh()}>تلاش دوباره</button>
          </p>
        )
        : name === undefined ? <p>در حال بارگذاری…</p>
        : name === null ? (needsSetup ? <SetupForm onDone={refresh} /> : <AuthForms desktop={env.desktop} onSignedIn={refresh} />)
        : (
          <>
            <p>کاربر: <strong>{name}</strong> <button onClick={() => void signOut()}>خروج</button></p>
            <Projects onSessionLost={refresh} onOpen={setProject} />
          </>
        )}
    </main>
  );
}
