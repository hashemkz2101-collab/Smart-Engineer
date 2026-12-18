"use client";

import { useEffect, useState } from "react";
import { ApiError, type ProjectDetail } from "@smart-engineer/api-client";
import { api, configured, localMode, readToken, writeToken } from "./session";
import { AuthForms } from "./auth-forms";
import { LocalAuth } from "./local-auth";
import { Projects } from "./projects";
import { Editor } from "./editor/editor";

export default function Home() {
  // undefined: still checking the stored session
  const [name, setName] = useState<string | null | undefined>(undefined);
  const [offline, setOffline] = useState(false);
  const [setupRequired, setSetupRequired] = useState(false);
  const [project, setProject] = useState<ProjectDetail | null>(null);

  async function refresh() {
    setOffline(false);
    if (localMode) {
      try {
        const status = await api.localStatus();
        setSetupRequired(status.setup_required);
        if (status.setup_required) { writeToken(null); return setName(null); }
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

  useEffect(() => { void refresh(); }, []);

  // the desktop backend starts together with the window: keep trying for a short while
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!(localMode && offline && tries < 40)) return;
    const timer = setTimeout(() => { setTries(tries + 1); void refresh(); }, 1000);
    return () => clearTimeout(timer);
  }, [offline, tries]);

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
      {!configured ? <p role="alert">آدرس سرور تنظیم نشده است.</p>
        : offline ? (
          <p role="alert">ارتباط با سرور برقرار نشد. <button onClick={() => void refresh()}>تلاش دوباره</button></p>
        )
        : name === undefined ? <p>در حال بارگذاری…</p>
        : name === null ? (
          localMode ? <LocalAuth setupRequired={setupRequired} onSignedIn={refresh} />
            : <AuthForms onSignedIn={refresh} />
        )
        : (
          <>
            <p>کاربر: <strong>{name}</strong> <button onClick={() => void signOut()}>خروج</button></p>
            <Projects onSessionLost={refresh} onOpen={setProject} />
          </>
        )}
    </main>
  );
}
