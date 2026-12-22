"use client";
import { useEffect, useRef } from "react";

export async function api<T = any>(url: string, body: object): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
  const j = await r.json().catch(() => ({ error: "The server did not answer correctly." }));
  if (!r.ok) throw Object.assign(new Error(j.error ?? "Request failed."), { status: r.status });
  return j;
}
export const Logo = () => <><img className="care lt" src="/care.png" alt="Team C.A.R.E" /><img className="care dk" src="/care-white.png" alt="Team C.A.R.E" /></>;
export function ThemeButton() {
  return <button className="btn sm icon" aria-label="Switch light or dark mode" onClick={() => {
    const d = document.documentElement, dark = d.dataset.theme !== "dark";
    if (dark) d.dataset.theme = "dark"; else delete d.dataset.theme;
    try { localStorage.setItem("theme", dark ? "dark" : "light"); } catch {}
  }}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><circle cx="12" cy="12" r="9" /><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" /></svg></button>;
}
export const Organizer = ({ name }: { name: string }) => <div className="org"><img src="/science-spark.png" alt="" /><span>Organized by<b>{name}</b></span></div>;
export function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    return () => before?.focus?.();
  }, []);
  return <div className="modal" onKeyDown={(e) => {
    if (e.key === "Escape") onClose?.();
    if (e.key === "Tab") {
      const f = [...ref.current!.querySelectorAll<HTMLElement>("button,a[href],input,textarea,select")].filter((x) => !x.hasAttribute("disabled"));
      if (!f.length) return e.preventDefault();
      const at = document.activeElement;
      if (e.shiftKey && (at === f[0] || at === ref.current)) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && at === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  }}><div ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}><h2>{title}</h2>{children}</div></div>;
}
export const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), p = (n: number) => String(n).padStart(2, "0");
  return (h ? h + ":" : "") + p(Math.floor((s % 3600) / 60)) + ":" + p(s % 60);
};
/** Fixed-width digits so a running clock does not shake. */
export const Digits = ({ t }: { t: string }) => <>{[...t].map((c, i) => <span key={i} className={/\d/.test(c) ? "tn" : undefined}>{c}</span>)}</>;
export const dur = (ms: number | null) => {
  if (ms == null) return "—";
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
};
export const dhaka = (t: number | string | null | undefined, o: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit", second: "2-digit" }) =>
  t ? new Date(t).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", hour12: true, ...o }) : "—";
export const SECTION: Record<string, string> = { mcq: "Multiple choice", short: "Short answer", problem: "Problem solving" };
