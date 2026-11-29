"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ApiError, type ProjectDetail, type ProjectSummary } from "@smart-engineer/api-client";
import { api, message } from "./session";

export function Projects({ onSessionLost, onOpen }: {
  onSessionLost: () => Promise<void>; onOpen: (project: ProjectDetail) => void;
}) {
  const [deleted, setDeleted] = useState(false);
  const [items, setItems] = useState<ProjectSummary[] | null>(null);
  const [status, setStatus] = useState("");

  async function run(action: () => Promise<unknown>, showDeleted = deleted) {
    setStatus("");
    try {
      await action();
      setItems(await api.listProjects(showDeleted));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return onSessionLost();
      setStatus(message(error));
    }
  }

  useEffect(() => { setItems(null); void run(async () => {}, deleted); }, [deleted]);

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = String(new FormData(form).get("project") ?? "").trim();
    if (name) void run(async () => { await api.createProject(name); form.reset(); });
  }

  return (
    <section>
      <h2>{deleted ? "پروژه‌های حذف‌شده" : "پروژه‌های من"}</h2>
      {!deleted && (
        <form onSubmit={create}>
          <label>نام پروژه جدید<input name="project" required maxLength={200} /></label>
          <button type="submit">ساخت پروژه</button>
        </form>
      )}
      <p role="status">{status}</p>
      {items === null ? <p>در حال بارگذاری…</p> : items.length === 0 ? <p>پروژه‌ای نیست.</p> : (
        <ul>
          {items.map((p) => (
            <li key={p.id}>
              <span>{p.name} <small>(نسخه {p.current_version})</small></span>
              {deleted
                ? <button onClick={() => void run(() => api.undeleteProject(p.id))}>بازگردانی</button>
                : (
                  <span>
                    <button onClick={() => void run(async () => onOpen(await api.readProject(p.id)))}>باز کردن</button>{" "}
                    <button onClick={() => void run(() => api.deleteProject(p.id))}>حذف</button>
                  </span>
                )}
            </li>
          ))}
        </ul>
      )}
      <button onClick={() => setDeleted(!deleted)}>
        {deleted ? "نمایش پروژه‌های فعال" : "نمایش حذف‌شده‌ها"}
      </button>
    </section>
  );
}
