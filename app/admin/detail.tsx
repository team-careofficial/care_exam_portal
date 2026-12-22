"use client";
import { useCallback, useEffect, useState } from "react";
import { clock, dhaka, dur, Modal, SECTION } from "../ui";
import { act, CodeBox, EVENT, Marker, Review, Rubric, Stat } from "./tabs";

export function Detail({ id, back, reload, exam }: { id: number; back: () => void; reload: () => void; exam: any }) {
  const [d, setD] = useState<any>(null), [err, setErr] = useState(""), [dlg, setDlg] = useState<string | null>(null), [code, setCode] = useState<any>(null), [st, setSt] = useState("none"), [note, setNote] = useState(""), [msg, setMsg] = useState("");
  const load = useCallback(async (first = false) => { const r = await act({ action: "detail", id }, setErr); if (r) { setD(r); if (first) { setSt(r.row.reviewStatus); setNote(r.row.reviewNote); } } }, [id]);
  useEffect(() => { load(true); }, [load]);
  if (!d) return <p className={err ? "msg bad" : "mute"}>{err || "Loading…"}</p>;
  const r = d.row, go = async (b: object) => { const x = await act({ id, ...b }, setErr); if (x) { setDlg(null); await load(); reload(); } return x; };
  return <>
    <div className="row"><button className="btn sm" onClick={back}>← Back</button>{r.attemptId && <a className="btn sm" target="_blank" href={`/admin/print?id=${id}`}>Print / PDF</a>}
      <button className="btn sm" onClick={() => setDlg("edit")}>Edit details</button><button className="btn sm" onClick={() => setDlg("code")}>New unique ID</button>
      {r.attemptId && <button className="btn sm" onClick={() => setDlg("time")}>{r.submittedAt ? "Reopen with extra time" : "Give extra time"}</button>}{r.status === "Active" && <button className="btn sm bad" onClick={() => setDlg("end")}>End attempt</button>}
      {r.studentId.startsWith("TEST") && r.attemptId && <button className="btn sm" onClick={() => go({ action: "resetTest" })}>Reset test account</button>}{!r.attemptId && !r.studentId.startsWith("TEST") && <button className="btn sm bad" onClick={() => setDlg("remove")}>Remove</button>}</div>
    {err && !dlg && <p className="msg bad">{err}</p>}
    <div><h2>{r.name}</h2><p className="mute num">{r.studentId} · {r.email}</p><div className="row" style={{ marginTop: 10 }}><Stat s={r.status} /><Review r={r} /></div></div>
    {r.attemptId && <>
      <div className="stats num">{[["Total", r.total ?? "Pending"], ["Rank", r.rank ?? "—"], ["MCQ", r.mcq ?? "—"], ["Short answer", r.short ?? "—"], ["Problem solving", r.problem ?? "—"], ["Started", dhaka(r.startedAt)], ["Submitted", dhaka(r.submittedAt)], ["Time used", r.submittedAt ? dur(r.submittedAt - r.startedAt) : "—"]].map(([l, v]) => <div key={l}><b style={{ fontSize: "1.15rem" }}>{v}</b><span className="small mute">{l}</span></div>)}</div>
      <h2>Integrity report</h2>
      <div className="stats num">{[["Page exits", r.exits], ["Total away", dur(r.awayMs)], ["Longest", dur(r.longestMs)], ["Focus losses", r.focusLosses], ["Refreshes", r.refreshes], ["Interruptions", r.interruptions], ["Copy/paste", r.clipboard], ["Other sign-ins", r.duplicates], ["Left fullscreen", r.fullscreenExits]].map(([l, v]) => <div key={l}><b style={{ fontSize: "1.15rem" }}>{v}</b><span className="small mute">{l}</span></div>)}</div>
      <p className="small mute">This is what the browser reported. A phone call, a notification or a weak connection can cause the same events, and some activity cannot be detected. It is not proof of misconduct.</p>
      {d.events.length ? <div className="tbl"><table className="num"><thead><tr><th>Event</th><th>Left</th><th>Returned</th><th>Duration</th><th>Question</th><th>Time left</th><th>Detected by</th></tr></thead><tbody>{d.events.map((e: any) => <tr key={e.id}><td>{EVENT[e.type]}</td><td>{dhaka(e.departed_at)}</td><td>{e.duration_ms ? dhaka(e.returned_at) : "—"}</td><td>{e.returned_at ? (e.duration_ms ? <>{dur(e.duration_ms)} <span className="mute">{e.estimated ? "estimated" : "confirmed"}</span></> : "—") : <span className="tag warn">Away now</span>}</td><td>{e.question ?? "—"}</td><td>{e.remaining_s != null ? clock(e.remaining_s * 1000) : "—"}</td><td className="small mute">{e.source}</td></tr>)}</tbody></table></div> : <p className="mute">No activity recorded.</p>}
      <div className="card" style={{ maxWidth: 720 }}><h3>Administrator review</h3><label className="f">Decision<select value={st} onChange={(e) => { setSt(e.target.value); setMsg(""); }}><option value="none">Not reviewed</option><option value="cleared">Cleared: no problem found</option><option value="concern">Concern noted: result stays</option><option value="withheld">Withhold result</option><option value="disqualified">Disqualify</option></select></label>
        <label className="f">Reason and evidence<textarea rows={3} value={note} onChange={(e) => { setNote(e.target.value); setMsg(""); }} /></label>{r.reviewedBy && <p className="small mute">Last reviewed by {r.reviewedBy}.</p>}{msg && <p className="msg ok">{msg}</p>}
        <div><button className="btn pri" onClick={async () => { if (await go({ action: "review", status: st, note })) setMsg("Review saved."); }}>Save review</button></div></div>
      <h2>Answer script</h2>
      {!r.submittedAt && <p className="msg">Still writing. Answers below are live.</p>}
      {d.answers.map((a: any) => <section key={a.pos} className="card"><div className="row between"><b className="num">{a.pos}. {a.topic}</b><span className="small mute num">{a.slot}{a.variant} · {SECTION[a.section]} · {a.score ?? "—"} / {a.marks}</span></div><p className="pw">{a.prompt}</p>{a.code && <pre>{a.code}</pre>}
        {a.section === "mcq" ? <div className="stack" style={{ gap: 6 }}>{a.options.map((o: string, i: number) => <p key={i} className={i === a.correct ? "msg ok" : i === a.choice ? "msg bad" : "ans"}>{o}{i === a.choice ? " (chosen)" : ""}{i === a.correct ? " ✓" : ""}</p>)}{a.choice == null && <p className="mute">Not answered</p>}</div>
          : !a.answer.trim() ? <p className="mute">Not answered</p> : <><Rubric q={a} />{r.submittedAt && !exam.published_at ? <Marker a={a} attemptId={r.attemptId} onSaved={() => { load(); reload(); }} /> : <p className="ans pw">{a.answer}</p>}</>}</section>)}
    </>}
    {dlg && <Modal title={({ edit: "Edit details", code: "Create a new unique ID?", time: r.submittedAt ? "Reopen this attempt" : "Give extra time", end: "End this attempt now?", remove: "Remove participant?" } as any)[dlg]} onClose={() => setDlg(null)}><form className="stack" onSubmit={async (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.currentTarget));
      if (dlg === "code") { const x = await go({ action: "newAccessCode" }); if (x) setCode(x); } else if (dlg === "remove") { if (await go2()) back(); } else await go({ action: { edit: "editParticipant", time: "giveTime", end: "endAttempt" }[dlg], ...v });
      async function go2() { const x = await act({ id, action: "removeParticipant" }, setErr); if (x) reload(); return x; } }}>
      {dlg === "edit" && <><label className="f">Full name<input name="name" defaultValue={r.name} required /></label><label className="f">Email<input name="email" defaultValue={r.email} /></label></>}
      {dlg === "code" && <p>The old unique ID stops working, and the student is signed out.</p>}{dlg === "remove" && <p>{r.name} will no longer be able to sign in.</p>}
      {dlg === "time" && <><p>Use this for a real problem, such as a power cut. It is written to the audit log.</p><label className="f">Minutes<input name="minutes" type="number" min={1} max={120} defaultValue={5} required /></label></>}{(dlg === "time" || dlg === "end") && <label className="f">Reason<input name="reason" required /></label>}
      {err && <p className="msg bad">{err}</p>}<div className="row"><button type="button" className="btn" onClick={() => setDlg(null)}>Cancel</button><button className="btn pri">{dlg === "end" ? "End attempt" : dlg === "remove" ? "Remove" : dlg === "code" ? "Create unique ID" : "Save"}</button></div></form></Modal>}
    {code && <CodeBox c={code} close={() => setCode(null)} />}
  </>;
}
