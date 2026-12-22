/**
 * Records detectable page activity. One real departure fires several browser events (blur, visibilitychange, pagehide);
 * they are merged into one episode. Everything here runs in the student's browser, so treat it as evidence, not proof.
 */
export type Ev = { id: string; type: string; source: string; departed: number; returned: number | null; estimated: boolean; q: number };
type Episode = { id: string; departed: number; wall: number; hidden: boolean; unload: boolean; src: string[]; q: number };

const uuid = () => {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

export function startMonitor(o: { attemptId: string; now: () => number; q: () => number; emit: (e: Ev, urgent: boolean) => void; onExit: () => void; onBlocked: (what: string) => void }) {
  const KEY = "care-away-" + o.attemptId;
  let ep: Episode | null = null, gone = false, blurTimer: ReturnType<typeof setTimeout> | undefined, wasFull = !!document.fullscreenElement;
  const store = (e: Episode | null) => { try { e ? localStorage.setItem(KEY, JSON.stringify(e)) : localStorage.removeItem(KEY); } catch {} };
  const one = (type: string, source: string) => o.emit({ id: uuid(), type, source, departed: o.now(), returned: o.now(), estimated: false, q: o.q() }, false);
  const send = (e: Episode, returned: number | null, estimated = false, type?: string) =>
    o.emit({ id: e.id, type: type ?? (e.hidden ? "page_exit" : "focus_loss"), source: e.src.join("+"), departed: e.departed, returned, estimated, q: e.q }, returned == null);

  // An episode left open by the previous page: a refresh, or the page was closed and reopened.
  try {
    const old = JSON.parse(localStorage.getItem(KEY) ?? "null") as Episode | null;
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    if (old) {
      const back = Math.max(old.departed, old.departed + (Date.now() - old.wall));
      const refresh = old.unload && nav?.type === "reload";
      send(old, back, !refresh, refresh ? "refresh" : "page_exit");
      if (!refresh) setTimeout(o.onExit, 1200);
      store(null);
    }
  } catch {}

  const leave = (src: string, hidden: boolean) => {
    if (!ep) ep = { id: uuid(), departed: o.now(), wall: Date.now(), hidden, unload: false, src: [src], q: o.q() };
    else { if (!ep.src.includes(src)) ep.src.push(src); }
    const upgraded = hidden && !ep.hidden; if (hidden) ep.hidden = true;
    store(ep);
    return upgraded;
  };
  const back = () => {
    if (gone) return; // the page is unloading
    clearTimeout(blurTimer);
    if (!ep || document.visibilityState !== "visible" || !document.hasFocus()) return;
    const e = ep; ep = null; store(null);
    // Sleeping phones can pause the page clock, so the wall clock is also checked.
    send(e, Math.max(o.now(), e.departed + (Date.now() - e.wall)));
    if (e.hidden) o.onExit();
  };
  const vis = () => {
    if (gone) return;
    if (document.visibilityState === "hidden") { clearTimeout(blurTimer); leave("visibilitychange", true); send(ep!, null); }
    else back();
  };
  const blur = () => {
    const at = o.now(), wall = Date.now(); clearTimeout(blurTimer);
    // Wait briefly: a blur followed by "hidden" is a single departure.
    blurTimer = setTimeout(() => { if (!document.hasFocus() && !ep) { leave("blur", false); ep!.departed = at; ep!.wall = wall; store(ep); } }, 250);
  };
  const hide = () => { leave("pagehide", true); const e: Episode = ep!; e.unload = Date.now() - e.wall < 1500; store(e); send(e, null); gone = true; };
  const show = () => { gone = false; back(); };
  const full = () => { const f = !!document.fullscreenElement; if (wasFull && !f) one("fullscreen_exit", "fullscreenchange"); wasFull = f; };
  const clip = (e: ClipboardEvent) => { e.preventDefault(); one(e.type, "clipboard"); o.onBlocked(e.type === "paste" ? "Pasting" : "Copying"); };
  // Some mobile browsers skip the focus event on return, so check regularly.
  const poll = setInterval(back, 1000);

  document.addEventListener("visibilitychange", vis); window.addEventListener("blur", blur); window.addEventListener("focus", back);
  window.addEventListener("pagehide", hide); window.addEventListener("pageshow", show); document.addEventListener("fullscreenchange", full);
  for (const t of ["copy", "cut", "paste"] as const) document.addEventListener(t, clip);
  return () => {
    clearInterval(poll); clearTimeout(blurTimer); store(null);
    document.removeEventListener("visibilitychange", vis); window.removeEventListener("blur", blur); window.removeEventListener("focus", back);
    window.removeEventListener("pagehide", hide); window.removeEventListener("pageshow", show); document.removeEventListener("fullscreenchange", full);
    for (const t of ["copy", "cut", "paste"] as const) document.removeEventListener(t, clip);
  };
}
export const newId = uuid;
