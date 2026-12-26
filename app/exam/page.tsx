"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { StudentState } from "@/lib/exam";
import { api, clock, Credit, dhaka, Digits, Logo } from "../ui";
import { StudentLogin } from "../login";
import { Certificates } from "../certificates";
import { Workspace } from "./workspace";

const Closed = () => <div className="stack"><h1 style={{ fontSize: "2rem" }}>The examination is closed.</h1><p>No one can start now. The winners are on the home page.</p><div className="row"><Link className="btn pri" href="/">See the winners</Link><Link className="btn" href="/result">Get certificates</Link></div></div>;

export default function ExamPage() {
  const [s, setS] = useState<StudentState | null>(null), [auth, setAuth] = useState<"load" | "out" | "in">("load"), [note, setNote] = useState(""), [err, setErr] = useState(""), [over, setOver] = useState(false);
  const load = useCallback(async () => {
    setErr("");
    try { setS(await api("/api/exam", { action: "state" })); setAuth("in"); }
    catch (e: any) { if (e.status === 401) { const x = await api("/api/names", { test: new URLSearchParams(location.search).has("test") }).catch(() => null); setOver(!!x?.over); setAuth("out"); } else setErr(e.message || "Cannot reach the server."); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const kicked = useCallback((m: string) => { setNote(m); setS(null); setAuth("out"); }, []);

  if (auth === "in" && s?.phase === "active") return <Workspace key={s.attemptId + s.deadline} s={s} onEnd={load} onKicked={kicked} />;
  return <><header className="wrap top"><Link href="/" aria-label="Home"><Logo /></Link></header>
    <main className="narrow">
      {err && <div className="stack"><p className="msg bad" role="alert">{err}</p><button className="btn" onClick={load}>Try again</button></div>}
      {!err && auth === "load" && <p className="mute">Loading…</p>}
      {auth === "out" && over && <Closed />}
      {auth === "out" && !over && <StudentLogin note={note} onDone={() => { setNote(""); load(); }} />}
      {auth === "in" && s?.phase === "ready" && !s.student.test && s.exam.winners && <Closed />}
      {auth === "in" && s?.phase === "ready" && (s.student.test || !s.exam.winners) && <Ready s={s} onStart={setS} onLogout={async () => { await api("/api/logout", {}); setAuth("out"); }} />}
      {auth === "in" && s?.phase === "done" && s.kind === "cancelled" && <div className="stack">
        <h1 style={{ fontSize: "2rem" }}>Your examination was cancelled.</h1>
        <p className="msg bad bn" lang="bn">পরীক্ষার পেজ থেকে {bn(s.exam.cancelAt)} বার বের হওয়ায় আপনার পরীক্ষা বাতিল হয়েছে ({dhaka(s.submittedAt)})।</p>
        <p className="bn" lang="bn">ফোন আসা বা কারেন্ট যাওয়ার মতো সত্যিকারের সমস্যা হয়ে থাকলে এখনই আপনার instructor-কে জানান। আপনার উত্তরগুলো রাখা আছে।</p>
      </div>}
      {auth === "in" && s?.phase === "done" && s.kind !== "cancelled" && <div className="stack">
        <h1 style={{ fontSize: "2rem" }}>{s.kind === "auto" ? "Time is up. Your answers were submitted." : "Your examination is submitted."}</h1>
        <p>Thank you, {s.student.name}. We received your paper at {dhaka(s.submittedAt)} (Dhaka time). You can close this page.</p>
        <Certificates />
        <p className="mute">{s.exam.resultsAt ? `Results are planned for ${dhaka(s.exam.resultsAt, { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })} on the results page.` : "Your result appears on the results page after the examiners finish marking and publish it."}</p>
        <div className="row"><Link className="btn" href="/result">Results page</Link></div>
      </div>}
      <div style={{ marginTop: 48 }}><Credit /></div>
    </main></>;
}

const bn = (n: number | string) => String(n).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[+d]);
function Ready({ s, onStart, onLogout }: { s: StudentState; onStart: (s: StudentState) => void; onLogout: () => void }) {
  const [ok, setOk] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [now, setNow] = useState(s.now);
  useEffect(() => { const p = performance.now(), w = Date.now(), id = setInterval(() => setNow(s.now + Math.max(performance.now() - p, Date.now() - w)), 500); return () => clearInterval(id); }, [s.now]);
  const e = s.exam, open = e.opensAt ? +new Date(e.opensAt) : Infinity, last = e.lastStart ? +new Date(e.lastStart) : -Infinity;
  const can = s.student.test || (now >= open && now <= last), t = (x: string | null) => dhaka(x, { hour: "numeric", minute: "2-digit" });
  const left = Math.max(0, open - now), h = Math.floor(left / 3600_000);
  return <div className="stack" style={{ gap: 26 }}>
    <div className="panel navy" style={{ display: "grid", gap: 4 }}><p className="mute">{e.title}</p><h1 style={{ fontSize: "1.7rem" }}>{s.student.name}</h1><p>{s.student.id}</p></div>
    {s.student.test && <p className="msg warn">Test account. You can start at any time. This attempt is not counted in the results.</p>}
    <section className="stack bn" lang="bn"><h2>পরীক্ষা শুরুর আগে সব নির্দেশনা পড়ুন</h2>
      <ol className="rules">
        <li><span>সময় <b>{bn(e.duration)} মিনিট</b>। প্রশ্ন {bn(e.questions)}টি, মোট {bn(e.marks)} নম্বর: ২০টি MCQ (২ করে), ৬টি short answer (৫ করে), ৪টি problem (৭.৫ করে)।</span></li>
        <li><span>পরীক্ষা খোলা থাকবে {t(e.opensAt)} থেকে {t(e.closesAt)} পর্যন্ত। <b>{t(e.lastStart)}-এর পরে আর শুরু করা যাবে না।</b></span></li>
        <li><span><b>Start চাপলেই সময় গোনা শুরু হবে</b> এবং আর থামবে না। পেজ refresh করলে, বন্ধ করলে বা নেট চলে গেলেও সময় চলতে থাকবে।</span></li>
        <li><span>পরীক্ষা দেওয়া যাবে <b>একবারই</b>। সময় শেষ হলে উত্তর নিজে থেকেই জমা হয়ে যাবে।</span></li>
        <li><span>উত্তর নিজে থেকেই save হয়। নেট চলে গেলে লিখতে থাকুন, নেট ফিরলে save হবে। পেজ বন্ধ করবেন না।</span></li>
        <li><span>ভুল উত্তরে নম্বর কাটা যাবে না, তাই কোনো প্রশ্ন খালি রাখবেন না।</span></li>
        <li><span>আগে MCQ শেষ করুন (প্রায় ১৫ মিনিট), তারপর short answer (১২ মিনিট) আর problem (১৩ মিনিট)। আটকে গেলে <b>Mark</b> চেপে পরে ফিরে আসুন।</span></li>
        <li><span>লিখিত উত্তর বাংলা বা English, যেকোনোটায় দেওয়া যাবে। হিসাবের ধাপ দেখান, আংশিক নম্বর আছে।</span></li>
        {e.cancelAt > 0 ? <li><span><b>পরীক্ষার পেজ থেকে {bn(e.cancelAt)} বার বের হলে পরীক্ষা বাতিল হয়ে যাবে।</b> অন্য app বা tab-এ যাওয়া, home চাপা, ফোন ধরা বা স্ক্রিন lock করা, সবই বের হওয়া হিসেবে ধরা হবে। Copy আর paste বন্ধ থাকবে।</span></li>
          : <li><span><b>পরীক্ষার পেজ ছেড়ে যাবেন না।</b> অন্য app বা tab-এ গেলে, কতবার আর কতক্ষণ গেলেন তা রেকর্ড হবে। Copy আর paste বন্ধ থাকবে।</span></li>}
        <li><span>একা পরীক্ষা দিন। AI, নোট, ওয়েবসাইট বা অন্য কারও সাহায্য নেওয়া যাবে না।</span></li>
        <li><span>শুরুর আগে ফোনে চার্জ দিন, notification বন্ধ করে Do Not Disturb চালু করুন, যাতে কল না আসে। খাতা, কলম আর calculator রাখতে পারেন।</span></li>
      </ol></section>
    <label className="row bn" lang="bn" style={{ alignItems: "start", flexWrap: "nowrap", cursor: "pointer" }}><input type="checkbox" style={{ marginTop: 5 }} checked={ok} onChange={(x) => setOk(x.target.checked)} /><span>আমি সব নির্দেশনা পড়েছি। পেজ ছাড়ার নিয়মে আমার সম্মতি আছে, এবং আমি একা পরীক্ষা দেব।</span></label>
    {err && <p className="msg bad" role="alert">{err}</p>}
    {!can && (now < open ? (e.opensAt ? <div className="msg" style={{ textAlign: "center" }}><p className="mute">Starts in</p><p className="count"><Digits t={(h ? h + ":" : "") + clock(left % 3600_000)} /></p><p className="small mute">Keep this page open. The Start button turns on at {t(e.opensAt)}.</p></div> : <p className="msg">The date is not announced yet.</p>) : <p className="msg bad">The last starting time has passed.</p>)}
    <button className="btn pri wide" disabled={!ok || !can || busy} onClick={async () => {
      setBusy(true); setErr("");
      try { await document.documentElement.requestFullscreen?.(); } catch {}
      try { onStart(await api("/api/exam", { action: "start", agree: true })); } catch (x: any) { setErr(x.message || "Cannot reach the server. Try again."); setBusy(false); try { await document.exitFullscreen?.(); } catch {} }
    }}>{busy ? "Starting…" : `Start the ${e.duration}-minute examination`}</button>
    <p className="small mute" style={{ textAlign: "center" }}>Not {s.student.name}? <button className="btn sm" onClick={onLogout} style={{ marginLeft: 6 }}>Sign out</button></p>
  </div>;
}
