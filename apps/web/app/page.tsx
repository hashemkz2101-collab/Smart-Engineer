"use client";

import { useEffect, useState } from "react";
import { ApiError, type ProjectDetail } from "@smart-engineer/api-client";
import { api, configured, readToken, writeToken } from "./session";
import { AuthForms } from "./auth-forms";
import { Projects } from "./projects";
import { Editor } from "./editor/editor";

export default function Home() {
  // undefined: still checking the stored session
  const [name, setName] = useState<string | null | undefined>(undefined);
  const [offline, setOffline] = useState(false);
  const [project, setProject] = useState<ProjectDetail | null>(null);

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
        : name === null ? <AuthForms onSignedIn={refresh} />
        : (
          <>
            <p>کاربر: <strong>{name}</strong> <button onClick={() => void signOut()}>خروج</button></p>
            <Projects onSessionLost={refresh} onOpen={setProject} />
          </>
        )}
    </main>
  );
}
