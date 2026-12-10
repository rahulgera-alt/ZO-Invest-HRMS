"use client";
import { useEffect } from "react";
import { createPortal } from "react-dom";

/**
 * Apps Script modal / drawer: a blurred backdrop plus `.modal` (centred) or `.drawer` (right side).
 * Children supply `.modal-b` / `.drawer-b` and an optional `.drawer-f` footer. Esc and the backdrop close it.
 */
export function Modal({ open, onClose, title, sub, children, drawer, wide, bare }: {
  open: boolean; onClose: () => void; title?: React.ReactNode; sub?: React.ReactNode; children: React.ReactNode; drawer?: boolean; wide?: boolean; bare?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", k);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", k); document.body.style.overflow = prev; };
  }, [open, onClose]);
  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <>
      <div className="backdrop show" onClick={onClose} />
      <div className={`${drawer ? "drawer" : "modal"} show ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : undefined}>
        {bare ? null : (
          <div className="modal-h">
            <h4>{title}</h4>
            {sub ? <span className="muted" style={{ fontSize: 12 }}>{sub}</span> : null}
            <button type="button" className="x" onClick={onClose} aria-label="Close">×</button>
          </div>
        )}
        {children}
      </div>
    </>,
    document.body,
  );
}
