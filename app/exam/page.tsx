"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { StudentState } from "@/lib/exam";
import { api, dhaka, Logo, ThemeButton } from "../ui";
import { StudentLogin } from "../login";
import { Workspace } from "./workspace";

export default function ExamPage() {
  const [s, setS] = useState<StudentState | null>(null), [auth, setAuth] = useState<"load" | "out" | "in">("load"), [note, setNote] = useState(""), [err, setErr] = useState("");
  const load = useCallback(async () => {
    setErr("");
    try { setS(await api("/api/exam", { action: "state" })); setAuth("in"); }
    catch (e: any) { if (e.status === 401) setAuth("out"); else setErr(e.message || "Cannot reach the server."); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const kicked = useCallback((m: string) => { setNote(m); setS(null); setAuth("out"); }, []);

  if (auth === "in" && s?.phase === "active") return <Workspace key={s.attemptId + s.deadline} s={s} onEnd={load} onKicked={kicked} />;
  return <><header className="wrap top"><Link href="/" aria-label="Home"><Logo /></Link><ThemeButton /></header>
    <main className="narrow">
      {err && <div className="stack"><p className="msg bad" role="alert">{err}</p><button className="btn" onClick={load}>Try again</button></div>}
      {!err && auth === "load" && <p className="mute">Loading…</p>}
      {auth === "out" && <StudentLogin note={note} onDone={() => { setNote(""); load(); }} />}
      {auth === "in" && s?.phase === "ready" && <Ready s={s} onStart={setS} onLogout={async () => { await api("/api/logout", {}); setAuth("out"); }} />}
      {auth === "in" && s?.phase === "done" && <div className="stack">
        <h1 style={{ fontSize: "2rem" }}>{s.kind === "auto" ? "Time is up. Your answers were submitted." : "Your examination is submitted."}</h1>
        <p>Thank you, {s.student.name}. We received your paper at {dhaka(s.submittedAt)} (Dhaka time). You can close this page.</p>
        <p className="mute">Your result appears on the results page after the examiners finish marking and publish it.</p>
        <div className="row"><Link className="btn" href="/result">Results page</Link></div>
      </div>}
    </main></>;
}

function Ready({ s, onStart, onLogout }: { s: StudentState; onStart: (s: StudentState) => void; onLogout: () => void }) {
  const [ok, setOk] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [now, setNow] = useState(s.now);
  useEffect(() => { const p = performance.now(), id = setInterval(() => setNow(s.now + performance.now() - p), 1000); return () => clearInterval(id); }, [s.now]);
  const e = s.exam, open = e.opensAt ? +new Date(e.opensAt) : Infinity, last = e.lastStart ? +new Date(e.lastStart) : -Infinity;
  const can = s.student.test || (now >= open && now <= last);
  return <div className="stack" style={{ gap: 24 }}>
    <div><h1 style={{ fontSize: "2rem" }}>{e.title}</h1><p className="mute" style={{ marginTop: 6 }}>Check your details, then read the rules.</p></div>
    {s.student.test && <p className="msg warn">Test account. You can start at any time. This attempt is not counted in the results.</p>}
    <div className="card" style={{ gap: 4 }}><b>{s.student.name}</b><span className="num">{s.student.id}</span><span className="mute small">Not you? <button className="btn sm" onClick={onLogout} style={{ marginLeft: 6 }}>Sign out</button></span></div>
    <ul style={{ margin: 0, paddingLeft: "1.15em", display: "grid", gap: 8 }}>
      <li>{e.questions} questions, {e.marks} marks, <b>{e.duration} minutes</b>. There is no negative marking.</li>
      <li>The timer starts when you press Start. Refreshing, closing the page or losing connection does not stop it.</li>
      <li>You have one attempt. At the end of the time, your paper is submitted automatically.</li>
      <li>Stay on the examination page. The portal records page exits, focus changes, refreshes, connection drops, and copy or paste attempts.</li>
      <li>Copying and pasting are turned off.</li>
    </ul>
    <label className="row" style={{ alignItems: "start", flexWrap: "nowrap", cursor: "pointer" }}><input type="checkbox" checked={ok} onChange={(x) => setOk(x.target.checked)} /><span>I understand the rules, I agree to activity monitoring, and I will work alone.</span></label>
    {err && <p className="msg bad" role="alert">{err}</p>}
    {!can && <p className="msg">{now < open ? (e.opensAt ? `Starts at ${dhaka(e.opensAt, { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })} (Dhaka time). Keep this page open.` : "The date is not announced yet.") : "The last starting time has passed."}</p>}
    <button className="btn pri wide" disabled={!ok || !can || busy} onClick={async () => {
      setBusy(true); setErr("");
      try { await document.documentElement.requestFullscreen?.(); } catch {}
      try { onStart(await api("/api/exam", { action: "start", agree: true })); } catch (x: any) { setErr(x.message); setBusy(false); try { await document.exitFullscreen?.(); } catch {} }
    }}>{busy ? "Starting…" : `Start the ${e.duration}-minute examination`}</button>
  </div>;
}
