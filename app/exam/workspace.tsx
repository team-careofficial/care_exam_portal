"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { StudentState } from "@/lib/exam";
import { api, clock, Digits, Modal, SECTION } from "../ui";
import { type Ev, newId, startMonitor } from "./monitor";

type S = Extract<StudentState, { phase: "active" }>;
type A = { v: string | number | null; f: boolean; seq: number };
const bn = (n: number) => String(n).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[+d]);
const has = (v: A["v"]) => typeof v === "number" || (typeof v === "string" && v.trim() !== "");

export function Workspace({ s, onEnd, onKicked }: { s: S; onEnd: () => void; onKicked: (m: string) => void }) {
  const AK = "care-ans-" + s.attemptId, EK = "care-ev-" + s.attemptId;
  const [ans, setAns] = useState<Record<number, A>>(() => Object.fromEntries(s.questions.map((q) => [q.pos, { v: q.value, f: q.flagged, seq: q.seq }])));
  const [q, setQ] = useState(1), [left, setLeft] = useState(s.deadline - s.now), [net, setNet] = useState<"saved" | "saving" | "offline">("saved"), [savedAt, setSavedAt] = useState<number | null>(null);
  const [warn, setWarn] = useState<number | null>(null), [ask, setAsk] = useState(false), [map, setMap] = useState(false), [toast, setToast] = useState(""), [ending, setEnding] = useState(false);
  const base = useRef({ srv: s.now, perf: performance.now(), wall: Date.now() });
  const deadline = useRef(s.deadline), ansR = useRef(ans), qR = useRef(1), pend = useRef<Record<number, A>>({}), evs = useRef<Record<string, Ev>>({});
  const busy = useRef(false), again = useRef(false), dead = useRef(false), offAt = useRef<{ id: string; t: number } | null>(null), timer = useRef<ReturnType<typeof setTimeout>>(undefined), stopMon = useRef<() => void>(() => {});
  const head = useRef<HTMLHeadingElement>(null);
  const srvNow = useCallback(() => base.current.srv + performance.now() - base.current.perf, []);
  const keep = () => { try { localStorage.setItem(AK, JSON.stringify(pend.current)); localStorage.setItem(EK, JSON.stringify(Object.values(evs.current))); } catch {} };
  const packet = (action = "sync") => ({ action, attemptId: s.attemptId, q: qR.current, answers: Object.entries(pend.current).map(([pos, a]) => ({ pos: +pos, ...a })), events: Object.values(evs.current).slice(0, 60) });

  const finish = useCallback(() => {
    if (dead.current) return; dead.current = true; stopMon.current(); clearTimeout(timer.current);
    try { localStorage.removeItem(AK); localStorage.removeItem(EK); } catch {}
    try { if (document.fullscreenElement) document.exitFullscreen(); } catch {}
    onEnd();
  }, [AK, EK, onEnd]);

  const flush = useCallback(async (): Promise<boolean> => {
    if (dead.current) return true;
    if (busy.current) { again.current = true; return false; }
    busy.current = true;
    const p = packet(); if (p.answers.length) setNet((n) => (n === "offline" ? n : "saving"));
    const t0 = performance.now();
    try {
      const r = await api("/api/exam", p);
      if (dead.current) return true;
      base.current = { srv: r.now + (performance.now() - t0) / 2, perf: performance.now(), wall: Date.now() };
      if (r.submitted) { finish(); return true; }
      deadline.current = r.deadline;
      for (const x of r.saved) if (pend.current[x.pos] && pend.current[x.pos].seq <= x.seq) delete pend.current[x.pos];
      for (const e of p.events) { const c = evs.current[e.id]; if (c && c.returned === e.returned) delete evs.current[e.id]; }
      if (offAt.current) { const o = offAt.current; offAt.current = null; evs.current[o.id] = { id: o.id, type: "offline", source: "failed requests", departed: o.t, returned: srvNow(), estimated: true, q: qR.current }; again.current = true; }
      keep(); setSavedAt(Date.now()); setNet(Object.keys(pend.current).length ? "saving" : "saved");
      if (Object.keys(pend.current).length) again.current = true;
      return true;
    } catch (e: any) {
      if (e.status === 401) { dead.current = true; stopMon.current(); onKicked(e.message); return false; }
      if (e.status === 404) { finish(); return false; }
      if (!offAt.current) offAt.current = { id: newId(), t: srvNow() };
      setNet("offline"); return false;
    } finally {
      busy.current = false;
      if (again.current && !dead.current) { again.current = false; clearTimeout(timer.current); timer.current = setTimeout(flush, 300); }
    }
  }, [finish, onKicked, srvNow]); // eslint-disable-line

  const change = (pos: number, d: Partial<Pick<A, "v" | "f">>, wait: number) => {
    if (srvNow() >= deadline.current) return;
    const cur = ansR.current[pos], next = { ...cur, ...d, seq: Math.max(cur.seq + 1, Date.now()) };
    ansR.current = { ...ansR.current, [pos]: next }; pend.current[pos] = next; setAns(ansR.current); keep();
    setNet((n) => (n === "offline" ? n : "saving")); clearTimeout(timer.current); timer.current = setTimeout(flush, wait);
  };
  const go = (n: number) => { qR.current = n; setQ(n); setMap(false); window.scrollTo(0, 0); setTimeout(() => head.current?.focus({ preventScroll: true }), 0); };

  useEffect(() => {
    dead.current = false;
    // Answers that never reached the server before a refresh or a dropped connection
    try {
      const old = JSON.parse(localStorage.getItem(AK) ?? "{}") as Record<number, A>;
      for (const [k, a] of Object.entries(old)) if (ansR.current[+k] && a.seq > ansR.current[+k].seq) { pend.current[+k] = a; ansR.current = { ...ansR.current, [+k]: a }; }
      setAns(ansR.current);
      for (const e of JSON.parse(localStorage.getItem(EK) ?? "[]") as Ev[]) evs.current[e.id] = e;
    } catch {}
    let wantWarn = false;
    stopMon.current = startMonitor({
      attemptId: s.attemptId, now: srvNow, q: () => qR.current,
      emit: (e, urgent) => {
        evs.current[e.id] = e; keep();
        if (urgent) { try { navigator.sendBeacon("/api/exam", new Blob([JSON.stringify(packet())], { type: "application/json" })); } catch {} }
        else { clearTimeout(timer.current); timer.current = setTimeout(flush, 100); }
      },
      onExit: () => { wantWarn = true; flush().then(() => showWarn()); },
      onBlocked: (w) => { setToast(`${w} is turned off during the examination.`); setTimeout(() => setToast(""), 2500); },
    });
    // Keeps the screen on, so thinking on paper is not recorded as leaving the page.
    let lock: any = null;
    const awake = async () => { try { if (document.visibilityState === "visible") lock = await (navigator as any).wakeLock?.request("screen"); } catch {} };
    awake(); document.addEventListener("visibilitychange", awake);
    let known = s.exits;
    const showWarn = async () => {
      if (!wantWarn || dead.current) return; wantWarn = false;
      try { const r = await api("/api/exam", { action: "sync", attemptId: s.attemptId, q: qR.current, answers: [], events: [] }); known = Math.max(known, r.exits || known + 1); } catch { known++; }
      setWarn(known);
    };
    const beat = setInterval(flush, 12_000);
    let last = false; const told = new Set([10, 5, 1].filter((m) => deadline.current - srvNow() < m * 60_000));
    const tick = setInterval(() => {
      const l = deadline.current - srvNow(); setLeft(l);
      for (const m of [10, 5, 1]) if (l < m * 60_000 && !told.has(m)) { told.add(m); setToast(m === 1 ? "1 minute left. Your answers will be submitted automatically." : `${m} minutes left.`); setTimeout(() => setToast(""), 6000); }
      if (l < 3000 && !last) { last = true; flush(); } // final save while the server still accepts it
      if (l > 5000) last = false;
      if (l <= -400) flush();
    }, 250);
    const online = () => flush(), off = () => { if (!offAt.current) offAt.current = { id: newId(), t: srvNow() }; setNet("offline"); };
    window.addEventListener("online", online); window.addEventListener("offline", off); flush();
    return () => { document.removeEventListener("visibilitychange", awake); try { lock?.release(); } catch {} clearInterval(beat); clearInterval(tick); clearTimeout(timer.current); stopMon.current(); window.removeEventListener("online", online); window.removeEventListener("offline", off); };
  }, []); // eslint-disable-line

  const n = s.questions.length, cur = s.questions[q - 1], a = ans[q];
  const done = useMemo(() => s.questions.filter((x) => has(ans[x.pos].v)).length, [ans, s.questions]);
  const flags = s.questions.filter((x) => ans[x.pos].f).length;
  const Grid = () => <><div className="grid" role="group" aria-label="Questions">{s.questions.map((x) => { const y = ans[x.pos]; return <button key={x.pos} className={[has(y.v) && "an", y.f && "fl", x.pos === q && "cu"].filter(Boolean).join(" ")} onClick={() => go(x.pos)} aria-current={x.pos === q || undefined} aria-label={`Question ${x.pos}, ${has(y.v) ? "answered" : "not answered"}${y.f ? ", marked for review" : ""}`}>{x.pos}</button>; })}</div>
    <p className="small mute num">{done} answered · {n - done} not answered · {flags} marked for review</p></>;
  const submitNow = async () => {
    setEnding(true); setToast(""); clearTimeout(timer.current);
    try { while (busy.current) await new Promise((r) => setTimeout(r, 60)); await api("/api/exam", packet("submit")); finish(); }
    catch (e: any) { setEnding(false); if (e.status === 401) onKicked(e.message); else { setAsk(false); setToast("Not submitted: no connection. Your answers are kept. Try again."); setTimeout(() => setToast(""), 5000); } }
  };

  return <div className="ex">
    <header className="exbar"><div className="in">
      <div className="who small"><b>{s.student.name}</b><span className="mute num">{s.student.id}</span></div>
      <div className="right"><div className={"timer num" + (left < 300_000 ? " low" : "") + (left < 60_000 ? " last" : "")} role="timer" aria-label="Time left"><Digits t={clock(left)} /></div>
        <span role="status" className={"small " + (net === "offline" ? "off" : "mute")}>{net === "offline" ? "Offline. Answers kept on this device" : net === "saving" ? "Saving…" : savedAt ? "All answers saved" : "Connected"}</span></div>
    </div><div className="bar" role="progressbar" aria-label="Answered" aria-valuenow={done} aria-valuemax={n}><i style={{ width: `${(done / n) * 100}%` }} /></div></header>

    <main className="exmain"><section className="q stack">
      <div className="row between"><h1 ref={head} tabIndex={-1} style={{ fontSize: "1rem", outline: "none", letterSpacing: 0 }} className="num">Question {q} of {n}</h1><span className="small mute num">{SECTION[cur.section]} · {cur.marks} marks</span></div>
      <p className="p nosel pw">{cur.prompt}</p>
      {cur.code && <pre className="nosel" tabIndex={0} aria-label="Code">{cur.code}</pre>}
      {cur.options ? <div className="stack" style={{ gap: 10 }} role="radiogroup" aria-label="Options">{cur.options.map((t, i) => <button key={i} className="opt nosel" role="radio" aria-checked={a.v === i} onClick={() => change(q, { v: i }, 150)}><i>{"ABCDEFGH"[i]}</i><span>{t}</span></button>)}
        {typeof a.v === "number" && <div><button className="btn sm" onClick={() => change(q, { v: null }, 150)}>Clear answer</button></div>}</div>
        : <label className="f">Your answer<textarea key={q} rows={cur.section === "problem" ? 14 : 8} maxLength={6000} value={String(a.v ?? "")} spellCheck={false} autoCorrect="off" autoCapitalize="off" autoComplete="off"
          style={{ fontFamily: /sketch|loop\(\)|logic/i.test(cur.prompt) ? '"JetBrains Mono Variable", monospace' : undefined }} onChange={(e) => change(q, { v: e.target.value }, 900)} /></label>}
    </section>
      <aside className="side"><Grid /><button className="btn" onClick={() => setAsk(true)}>Submit examination</button></aside></main>

    <nav className="exnav" aria-label="Question navigation"><div className="in">
      <button className="btn" disabled={q === 1} onClick={() => go(q - 1)} aria-label="Previous question">←</button>
      <button className="btn" aria-pressed={a.f} onClick={() => change(q, { f: !a.f }, 150)} style={a.f ? { background: "var(--warnbg)", color: "var(--warn)", borderColor: "var(--warn)" } : undefined}>{a.f ? "Marked" : "Mark"}</button>
      <button className="btn mapbtn num" onClick={() => setMap(true)}>{done}/{n}</button>
      {q < n ? <button className="btn pri grow" onClick={() => go(q + 1)}>Next</button> : <button className="btn pri grow" onClick={() => setAsk(true)}>Submit</button>}
    </div></nav>

    {map && <Modal title="Questions" onClose={() => setMap(false)}><Grid /><div className="row"><button className="btn" onClick={() => setMap(false)}>Close</button><button className="btn" onClick={() => { setMap(false); setAsk(true); }}>Submit examination</button></div></Modal>}
    {ask && <Modal title="Submit your examination?" onClose={() => !ending && setAsk(false)}>
      <p className="num"><b>{done}</b> answered, <b>{n - done}</b> not answered{flags ? <>, <b>{flags}</b> marked for review</> : null}. You have {clock(left)} left.</p>
      <p>After you submit, you cannot return to the paper.</p>
      <div className="row"><button className="btn" disabled={ending} onClick={() => setAsk(false)}>Keep working</button><button className="btn pri" disabled={ending} onClick={submitNow}>{ending ? "Submitting…" : "Submit now"}</button></div></Modal>}
    {warn != null && !ask && s.cancelAt > 0 && <Modal title={warn >= s.cancelAt - 1 ? "Last warning" : "You left the examination page"}>
      <p className="bn" lang="bn">আপনি পরীক্ষার পেজ থেকে <b>{bn(warn)} বার</b> বের হয়েছেন। {warn >= s.cancelAt - 1 ? <><b>আর একবার বের হলেই আপনার পরীক্ষা বাতিল হবে।</b></> : <>মোট <b>{bn(s.cancelAt)} বার</b> বের হলে পরীক্ষা বাতিল হবে।</>}</p>
      <p>Page exit {warn} of {s.cancelAt}. At {s.cancelAt}, your examination is cancelled. Your timer did not stop.</p>
      <button className="btn pri" onClick={() => { setWarn(null); try { document.documentElement.requestFullscreen?.()?.catch(() => {}); } catch {} }}>Continue the examination</button></Modal>}
    {warn != null && !ask && !s.cancelAt && <Modal title={warn >= s.flagAt ? "This attempt is flagged for review" : warn >= s.strongAt ? "You left the page again" : "You left the examination page"}>
      <p>{warn >= s.flagAt ? `The portal has recorded ${warn} page exits. An administrator will review the record after the examination. You can continue, and your marks are not reduced automatically.`
        : warn >= s.strongAt ? `This is page exit number ${warn}. At ${s.flagAt}, your attempt is flagged for an administrator to review. Stay on this page until you submit.`
          : "The portal recorded the time you left and returned. Please stay on this page until you submit. Your timer did not stop."}</p>
      <button className="btn pri" onClick={() => { setWarn(null); try { document.documentElement.requestFullscreen?.()?.catch(() => {}); } catch {} }}>Continue the examination</button></Modal>}
    {toast && <div className="toast" role="status">{toast}</div>}
  </div>;
}
