"use client";
import { useCallback, useEffect, useState } from "react";
import { api, Logo, ThemeButton } from "../ui";
import { Activity, Audit, Grading, Overview, Participants, Questions, Results, Settings, type Data } from "./tabs";
import { Detail } from "./detail";

const TABS = ["Overview", "Participants", "Grading", "Results", "Questions", "Activity", "Settings", "Audit log"] as const;
type Tab = (typeof TABS)[number];

export default function Admin() {
  const [d, setD] = useState<Data | null>(null), [out, setOut] = useState(false), [err, setErr] = useState(""), [tab, setTab] = useState<Tab>("Overview"), [open, setOpen] = useState<number | null>(null), [test, setTest] = useState(false);
  const load = useCallback(async () => {
    try { setD(await api("/api/admin", { action: "overview", test })); setOut(false); setErr(""); }
    catch (e: any) { if (e.status === 401) { setOut(true); setD(null); } else setErr(e.message); }
  }, [test]);
  useEffect(() => { load(); const id = setInterval(() => { if (document.visibilityState === "visible") load(); }, 6000); return () => clearInterval(id); }, [load]);

  if (out) return <><header className="wrap top"><Logo /><ThemeButton /></header><main className="narrow"><AdminLogin onDone={load} /></main></>;
  if (!d) return <main className="narrow"><p className={err ? "msg bad" : "mute"}>{err || "Loading…"}</p></main>;
  const p = { d, reload: load, open: setOpen, test };
  return <div className="adm">
    <nav className="admnav" aria-label="Administrator"><Logo />{TABS.map((t) => <button key={t} aria-current={tab === t && open == null ? "page" : undefined} onClick={() => { setTab(t); setOpen(null); }}>{t}</button>)}
      <span style={{ flex: 1 }} /><button onClick={async () => { await api("/api/logout", { role: "admin" }); setOut(true); }}>Sign out</button></nav>
    <main className="admmain">
      {err && <p className="msg bad">Connection problem: {err}</p>}
      <div className="row between"><h1 style={{ fontSize: "1.7rem" }}>{open != null ? "Participant" : tab}</h1><div className="row">
        {["Overview", "Participants", "Grading", "Activity"].includes(tab) && open == null && <label className="row small" style={{ cursor: "pointer" }}><input type="checkbox" checked={test} onChange={(e) => setTest(e.target.checked)} /> Test accounts</label>}<ThemeButton /></div></div>
      {open != null ? <Detail id={open} back={() => setOpen(null)} reload={load} exam={d.exam} />
        : tab === "Overview" ? <Overview {...p} /> : tab === "Participants" ? <Participants {...p} /> : tab === "Grading" ? <Grading {...p} /> : tab === "Results" ? <Results {...p} />
          : tab === "Questions" ? <Questions {...p} /> : tab === "Activity" ? <Activity {...p} /> : tab === "Settings" ? <Settings {...p} /> : <Audit />}
    </main></div>;
}
function AdminLogin({ onDone }: { onDone: () => void }) {
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  return <form className="stack" onSubmit={async (e) => { e.preventDefault(); const f = new FormData(e.currentTarget); setBusy(true); setErr("");
    try { await api("/api/login", { role: "admin", name: f.get("name"), password: f.get("password") }); onDone(); } catch (x: any) { setErr(x.message); } setBusy(false); }}>
    <h1 style={{ fontSize: "2rem" }}>Administrator</h1>
    <label className="f">Your name<input name="name" required maxLength={60} autoComplete="name" /></label>
    <label className="f">Password<input name="password" type="password" required autoComplete="current-password" /></label>
    {err && <p className="msg bad" role="alert">{err}</p>}<button className="btn pri wide" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button></form>;
}
