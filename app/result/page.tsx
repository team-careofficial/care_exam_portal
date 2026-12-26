"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { studentResult } from "@/lib/student-result";
import { api, Credit, Logo, Organizer, SECTION } from "../ui";
import { StudentLogin } from "../login";
import { Certificates } from "../certificates";
type R = Awaited<ReturnType<typeof studentResult>>;

export default function ResultPage() {
  const [r, setR] = useState<R | null>(null), [out, setOut] = useState(false), [err, setErr] = useState("");
  const load = useCallback(async () => { try { setR(await api("/api/exam", { action: "result" })); setOut(false); } catch (e: any) { if (e.status === 401) setOut(true); else setErr(e.message); } }, []);
  useEffect(() => { load(); }, [load]);
  return <><header className="wrap top"><Link href="/" aria-label="Home"><Logo /></Link></header><main className="narrow">
    {err && <p className="msg bad">{err}</p>}{!r && !out && !err && <p className="mute">Loading…</p>}
    {out && <StudentLogin onDone={load} />}
    {r && !out && <div className="stack" style={{ gap: 28 }}>
      <div><p className="mute">{r.title}</p><h1 style={{ fontSize: "2rem", marginTop: 4 }}>{r.student.name}</h1><p className="num mute">{r.student.id}</p></div>
      {r.state === "waiting" && <p className="msg">{r.winners ? <>The winners are announced on the <Link href="/">home page</Link>. You can download your certificates here.</> : "Results are not published yet. Please check again later."}</p>}
      {r.state === "absent" && <p className="msg">You did not take this examination.</p>}
      {r.state === "withheld" && <p className="msg warn">Your result is being held for review. Please contact the organizer.</p>}
      {r.state === "disqualified" && <p className="msg bad">This attempt was cancelled or disqualified, so it has no result. Please contact the organizer for the reason and to respond.</p>}
      {r.state === "ready" && <>
        <div className="panel row between"><div><p className="mute">Total</p><p className="count num">{r.total}<span className="mute" style={{ fontSize: "1.3rem" }}> / {r.max}</span></p><p className="num mute">{Math.round((r.total / r.max) * 1000) / 10}%</p></div>{r.rank && <div className="right"><p className="mute">Rank</p><p className="count num">{r.rank}</p><p className="num mute">of {r.of}</p></div>}</div>
        <div className="stack">{r.parts.map((p) => <div key={p.section}><div className="row between"><span>{SECTION[p.section]}</span><b className="num">{p.score} / {p.max}</b></div><div className="bar" style={{ height: 6, borderRadius: 9, overflow: "hidden", marginTop: 6 }}><i style={{ width: `${(p.score / p.max) * 100}%` }} /></div></div>)}</div>
        {r.feedback.length > 0 && <div className="stack"><h2>Examiner feedback</h2>{r.feedback.map((f) => <div className="card" key={f.pos} style={{ gap: 4 }}><b className="num small">Question {f.pos} · {f.score} / {f.marks}</b><p className="pw">{f.feedback}</p></div>)}</div>}
        <p className="small mute">Participants with equal marks share the same rank.</p></>}
      <Certificates />
      <div className="row between"><Organizer name={r.organizer} /><button className="btn sm" onClick={async () => { await api("/api/logout", {}); setR(null); setOut(true); }}>Sign out</button></div>
    </div>}
    <div style={{ marginTop: 48 }}><Credit /></div>
  </main></>;
}
