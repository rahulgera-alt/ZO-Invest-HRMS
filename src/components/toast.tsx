"use client";
import { useEffect, useState } from "react";

type T = { id: number; msg: string; type: "ok" | "err"; out?: boolean };

/** Same toasts as the Apps Script HRMS: bottom-centre, ✔ / ✖, fade out after a few seconds. */
export function toast(msg: string, type: "ok" | "err" = "ok") {
  window.dispatchEvent(new CustomEvent("hrms-toast", { detail: { msg, type } }));
}

let seq = 0;
export function Toaster() {
  const [list, setList] = useState<T[]>([]);
  useEffect(() => {
    const on = (e: Event) => {
      const { msg, type } = (e as CustomEvent<{ msg: string; type: "ok" | "err" }>).detail;
      const id = ++seq;
      setList((l) => [...l, { id, msg, type }]);
      setTimeout(() => {
        setList((l) => l.map((x) => (x.id === id ? { ...x, out: true } : x)));
        setTimeout(() => setList((l) => l.filter((x) => x.id !== id)), 260);
      }, type === "ok" ? 3200 : 5200);
    };
    window.addEventListener("hrms-toast", on);
    return () => window.removeEventListener("hrms-toast", on);
  }, []);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={`toast ${t.type} ${t.out ? "out" : ""}`}><i>{t.type === "ok" ? "✔" : "✖"}</i><span>{t.msg}</span></div>
      ))}
    </div>
  );
}
