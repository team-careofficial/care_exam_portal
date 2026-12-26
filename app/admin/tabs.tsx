"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Row } from "@/lib/results";
import { api, clock, dhaka, dur, Modal, SECTION } from "../ui";

export type Data = { rows: Row[]; now: number; ranking: { state: string; closed: boolean; pending: number; active: number; publishedAt: number | null }; exam: any };
export type P = { d: Data; reload: () => Promise<void>; open: (id: number) => void; test: boolean };
import { EVENT } from "./print/events";
export { EVENT };
const LABEL: Record<string, string> = { cleared: "Cleared", concern: "Concern noted", withheld: "Withheld", disqualified: "Disqualified" };
export const Review = ({ r }: { r: Row }) => r.reviewStatus !== "none" ? <span className={"tag " + (r.reviewStatus === "cleared" ? "ok" : r.reviewStatus === "concern" ? "warn" : "bad")}>{LABEL[r.reviewStatus]}</span> : r.flagged ? <span className="tag warn">Requires review</span> : <span className="mute">—</span>;
export const Stat = ({ s }: { s: string }) => <span className={"tag " + (s === "Active" ? "ok" : s === "Not started" ? "" : "brand")}>{s}</span>;
export const act = async (b: object, set: (s: string) => void) => { try { set(""); return (await api("/api/admin", b)) ?? {}; } catch (e: any) { set(e.message); return null; } };

export function Overview({ d, open }: P) {
  const r = d.rows, c = (f: (x: Row) => boolean) => r.filter(f).length, tot = r.filter((x) => x.total != null), act = r.filter((x) => x.status === "Active");
  return <>
    {!d.exam.opens_at && <p className="msg warn">The examination date is not set. Add it in Settings. Until then, only test accounts can start.</p>}
    <div className="stats num">{([["Registered", r.length], ["Not started", c((x) => !x.attemptId)], ["Writing now", act.length], ["Submitted", c((x) => !!x.submittedAt)], ["Auto-submitted", c((x) => x.status === "Auto-submitted")],
      ["With a page exit", c((x) => x.exits > 0)], ["Flagged", c((x) => x.flagged)], ["Answers to mark", d.ranking.pending], ["Fully marked", tot.length], ["Average score", tot.length ? (tot.reduce((a, x) => a + x.total!, 0) / tot.length).toFixed(1) : "—"]] as const).map(([l, v]) => <div key={l}><b>{v}</b><span className="small mute">{l}</span></div>)}</div>
    <h2>Writing now</h2>
    {!act.length ? <p className="mute">Nobody is writing at the moment.</p> : <div className="tbl"><table className="num"><thead><tr><th>Name</th><th>ID</th><th>Time left</th><th>Question</th><th>Answered</th><th>Page exits</th><th>Last signal</th></tr></thead><tbody>
      {act.map((x) => { const quiet = d.now - x.lastSeen!; return <tr key={x.id} className="go" onClick={() => open(x.id)}><td><button className="btn sm" style={{ border: 0, padding: 0, background: "none" }}>{x.name}</button></td><td>{x.studentId}</td><td>{clock(x.deadline! - d.now)}</td><td>{x.currentQ}</td><td>{x.answered}/{x.qcount}</td><td>{x.exits}</td><td>{quiet > 30_000 ? <span className="tag warn">{dur(quiet)} ago</span> : "Just now"}</td></tr>; })}</tbody></table></div>}
  </>;
}

const FILTERS: Record<string, (r: Row) => boolean> = { "Everyone": () => true, "No page exits": (r) => !!r.attemptId && r.exits === 0, "Exactly 1 exit": (r) => r.exits === 1, "2 exits": (r) => r.exits === 2, "3 or more exits": (r) => r.exits >= 3, "Away over 1 minute": (r) => r.awayMs > 60_000, "Flagged": (r) => r.flagged, "Reviewed": (r) => r.reviewStatus !== "none", "Not started": (r) => !r.attemptId };
export function Participants({ d, open, reload, test }: P) {
  const [q, setQ] = useState(""), [f, setF] = useState("Everyone"), [sort, setSort] = useState<[string, number]>(["studentId", 1]), [add, setAdd] = useState(false), [code, setCode] = useState<any>(null), [err, setErr] = useState("");
  const list = useMemo(() => d.rows.filter((r) => FILTERS[f](r) && (r.name + r.studentId).toLowerCase().includes(q.toLowerCase())).sort((a: any, b: any) => { const x = a[sort[0]], y = b[sort[0]]; return x == null ? 1 : y == null ? -1 : (x < y ? -1 : x > y ? 1 : 0) * sort[1]; }), [d.rows, q, f, sort]);
  const H = ({ k, t }: { k: string; t: string }) => <th aria-sort={sort[0] === k ? (sort[1] > 0 ? "ascending" : "descending") : undefined}><button onClick={() => setSort([k, sort[0] === k ? -sort[1] : 1])}>{t}{sort[0] === k ? (sort[1] > 0 ? " ↑" : " ↓") : ""}</button></th>;
  return <>
    <div className="row"><input style={{ flex: "1 1 200px", width: "auto" }} type="search" placeholder="Search name or ID" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} /><select style={{ width: "auto" }} aria-label="Filter" value={f} onChange={(e) => setF(e.target.value)}>{Object.keys(FILTERS).map((k) => <option key={k}>{k}</option>)}</select>{!test && <button className="btn" onClick={() => setAdd(true)}>Add participant</button>}</div>
    <div className="tbl"><table className="num"><thead><tr><H k="name" t="Name" /><H k="studentId" t="Student ID" /><H k="status" t="Exam status" /><H k="total" t="Score" /><H k="rank" t="Rank" /><H k="exits" t="Page exits" /><H k="awayMs" t="Total away" /><th>Review</th></tr></thead><tbody>
      {list.map((r) => <tr key={r.id} className="go" onClick={() => open(r.id)}><td><button style={{ border: 0, background: "none", padding: 0, fontWeight: 600, cursor: "pointer" }}>{r.name}</button></td><td>{r.studentId}</td><td><Stat s={r.status} /></td><td>{r.total ?? (r.submittedAt ? <span className="mute">{r.ungraded} to mark</span> : "—")}</td><td>{r.rank ?? "—"}</td><td>{r.attemptId ? r.exits : "—"}</td><td>{r.attemptId ? dur(r.awayMs) : "—"}</td><td><Review r={r} /></td></tr>)}</tbody></table></div>
    {!list.length && <p className="mute">No participants match.</p>}
    {add && <Modal title="Add participant" onClose={() => setAdd(false)}><form className="stack" onSubmit={async (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.currentTarget)); const r = await act({ action: "addParticipant", ...v }, setErr); if (r) { setAdd(false); setCode(r); reload(); } }}>
      <label className="f">Student ID<input name="studentId" required placeholder="26RC432" /></label><label className="f">Full name<input name="name" required /></label><label className="f">Email<input name="email" type="email" /></label>{err && <p className="msg bad">{err}</p>}<div className="row"><button type="button" className="btn" onClick={() => setAdd(false)}>Cancel</button><button className="btn pri">Add</button></div></form></Modal>}
    {code && <CodeBox c={code} close={() => setCode(null)} />}
  </>;
}
export const CodeBox = ({ c, close }: { c: { studentId: string; code: string }; close: () => void }) => <Modal title="Unique ID"><p>Send this to {c.studentId}. It is shown only once.</p><p className="count" style={{ userSelect: "all", fontSize: "1.6rem" }}>{c.code}</p><button className="btn pri" onClick={close}>I have saved it</button></Modal>;

type G = { attempt_id: string; pos: number; question_id: number; slot: number; variant: string; section: string; topic: string; marks: number; prompt: string; code: string | null; model_answer: string; rubric: string | null; answer: string; score: number | null; feedback: string; graded_by: string | null; student_id: string };
export function Marker({ a, attemptId, onSaved, who }: { a: { pos: number; marks: number; answer: string; score: number | null; feedback: string }; attemptId: string; onSaved: (score: number, feedback: string) => void; who?: string }) {
  const [score, setScore] = useState(a.score == null ? "" : String(a.score)), [fb, setFb] = useState(a.feedback), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const dirty = score !== (a.score == null ? "" : String(a.score)) || fb !== a.feedback;
  return <div className="card">{who && <div className="row between"><b className="num small">{who}</b>{a.score != null ? <span className="tag ok num">{a.score} / {a.marks}</span> : <span className="tag warn">Not marked</span>}</div>}
    <p className="pw ans" style={{ fontFamily: /[;{}]/.test(a.answer) ? '"JetBrains Mono Variable", monospace' : undefined, fontSize: /[;{}]/.test(a.answer) ? ".875rem" : undefined }}>{a.answer}</p>
    <div className="row" style={{ alignItems: "end" }}><label className="f" style={{ width: 116 }}>Marks / {a.marks}<input className="num" inputMode="decimal" value={score} onChange={(e) => setScore(e.target.value)} /></label><button className="btn sm" style={{ minHeight: 44 }} onClick={() => setScore("0")}>0</button><button className="btn sm" style={{ minHeight: 44 }} onClick={() => setScore(String(a.marks))}>Full</button></div>
    <label className="f">Feedback (optional)<textarea rows={2} value={fb} onChange={(e) => setFb(e.target.value)} /></label>{err && <p className="msg bad">{err}</p>}
    <div><button className="btn pri" disabled={busy || !dirty || score.trim() === ""} onClick={async () => { setBusy(true); const r = await act({ action: "grade", attemptId, pos: a.pos, score, feedback: fb }, setErr); setBusy(false); if (r) onSaved(Number(score), fb.trim()); }}>{busy ? "Saving…" : dirty || a.score == null ? "Save marks" : "Saved"}</button></div></div>;
}
export const Rubric = ({ q }: { q: { model_answer: string; rubric: string | null } }) => <details className="card"><summary>Model answer and marking guide</summary><pre className="pw">{q.model_answer}</pre>{q.rubric && <p className="pw">{q.rubric}</p>}</details>;
export function Grading({ test, reload }: P) {
  const [rows, setRows] = useState<G[] | null>(null), [err, setErr] = useState(""), [sel, setSel] = useState<number | null>(null), [todo, setTodo] = useState(false);
  useEffect(() => { setRows(null); setSel(null); act({ action: "grading", test }, setErr).then((r) => r && setRows(r.rows)); }, [test]);
  if (!rows) return <p className={err ? "msg bad" : "mute"}>{err || "Loading…"}</p>;
  const qs = [...new Map(rows.map((r) => [r.question_id, r])).values()], left = rows.filter((r) => r.score == null).length, cur = qs.find((q) => q.question_id === sel);
  const list = rows.filter((r) => r.question_id === sel);
  return <>
    <p>{rows.length ? <><b className="num">{rows.length - left} of {rows.length}</b> written answers marked. Names are hidden while marking. Blank answers get 0 automatically.</> : "Written answers appear here after participants submit."}</p>
    {!cur ? <div className="tbl"><table><thead><tr><th>Question</th><th>Section</th><th>Marks</th><th>Marked</th></tr></thead><tbody>{qs.map((q) => { const l = rows.filter((r) => r.question_id === q.question_id), m = l.filter((r) => r.score != null).length; return <tr key={q.question_id} className="go" onClick={() => setSel(q.question_id)}><td className="wr"><button style={{ border: 0, background: "none", padding: 0, textAlign: "left", cursor: "pointer" }}><b className="num">{q.slot}{q.variant}</b> {q.prompt.slice(0, 90)}…</button></td><td>{SECTION[q.section]}</td><td className="num">{q.marks}</td><td><span className={"tag num " + (m === l.length ? "ok" : "warn")}>{m} / {l.length}</span></td></tr>; })}</tbody></table></div>
      : <><div className="row"><button className="btn sm" onClick={() => setSel(null)}>← All questions</button><label className="row small"><input type="checkbox" checked={todo} onChange={(e) => setTodo(e.target.checked)} /> Only unmarked</label></div>
        <div className="card"><b className="num small mute">{cur.slot}{cur.variant} · {cur.topic} · {cur.marks} marks</b><p className="pw">{cur.prompt}</p>{cur.code && <pre>{cur.code}</pre>}</div><Rubric q={cur} />
        {list.filter((r) => !todo || r.score == null).map((r) => <Marker key={r.attempt_id} a={r} attemptId={r.attempt_id} who={"Paper " + r.attempt_id.slice(0, 6).toUpperCase()} onSaved={(score, feedback) => { setRows((x) => x!.map((y) => (y.attempt_id === r.attempt_id && y.pos === r.pos ? { ...y, score, feedback } : y))); reload(); }} />)}
        {todo && !list.some((r) => r.score == null) && <p className="msg ok">Every answer to this question is marked.</p>}</>}
  </>;
}

const REPORTS = [["merit", "Merit list"], ["results", "Full result sheet"], ["attendance", "Attendance"], ["integrity", "Integrity reports"], ["flagged", "Flagged participants"], ["activity", "Activity log"], ["questions", "Question performance"]];
export function Results({ d, reload, open, test }: P) {
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false), [sure, setSure] = useState(false), [real, setReal] = useState<Data | null>(test ? null : d);
  useEffect(() => { if (test) act({ action: "overview" }, setErr).then((r) => r && setReal(r)); else setReal(d); }, [d, test]);
  if (!real) return <p className="mute">Loading…</p>;
  const k = real.ranking, list = real.rows.filter((r) => r.rank).sort((a, b) => a.rank! - b.rank! || a.studentId.localeCompare(b.studentId)), t = list.map((r) => r.total!), out = real.rows.filter((r) => ["withheld", "disqualified"].includes(r.reviewStatus));
  const max = list[0]?.max ?? 100, bins = Array.from({ length: 10 }, (_, i) => t.filter((x) => Math.min(9, Math.floor((x / max) * 10)) === i).length), top = Math.max(1, ...bins);
  const pub = async (on: boolean) => { setBusy(true); await act({ action: "publish", on }, setErr); setBusy(false); setSure(false); reload(); };
  return <>
    <div className="card"><div className="row between"><div className="row"><h2>{k.state} ranking</h2>{k.state === "Published" && <span className="tag ok">Students can see results</span>}</div>
      {k.publishedAt ? <button className="btn" disabled={busy} onClick={() => pub(false)}>Unpublish</button> : <button className="btn pri" disabled={busy || k.state !== "Final"} onClick={() => setSure(true)}>Publish results</button>}</div>
      <p className="mute">{k.state === "Provisional" ? [!k.closed && "the examination window is still open or not set", k.active && `${k.active} still writing`, k.pending && `${k.pending} written answers not marked`].filter(Boolean).join(", ").replace(/^./, (c) => c.toUpperCase()) + "." : k.state === "Final" ? "Everything is marked. Check flagged participants before you publish." : `Published ${dhaka(k.publishedAt, { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })}.`} Equal marks share a rank. Page exits do not change marks or rank.</p>{err && <p className="msg bad">{err}</p>}</div>
    {list.length > 0 && <><div className="stats num">{[["Highest", Math.max(...t)], ["Average", (t.reduce((a, b) => a + b, 0) / t.length).toFixed(1)], ["Lowest", Math.min(...t)], ["Ranked", t.length]].map(([l, v]) => <div key={l}><b>{v}</b><span className="small mute">{l}</span></div>)}</div>
      <div className="card"><h3>Score distribution</h3><div style={{ display: "grid", gridTemplateColumns: "repeat(10,1fr)", gap: 4, alignItems: "end", height: 130 }} role="img" aria-label={"Participants per 10% band: " + bins.join(", ")}>{bins.map((b, i) => <div key={i} style={{ display: "grid", gap: 4, textAlign: "center" }} className="num small"><span>{b || ""}</span><i style={{ height: (b / top) * 78, background: "var(--brand)", borderRadius: "4px 4px 0 0", minHeight: 1 }} /><span className="mute" style={{ fontSize: ".72rem" }}>{i * 10}%</span></div>)}</div></div>
      <div className="tbl"><table className="num"><thead><tr><th>Rank</th><th>Name</th><th>ID</th><th>MCQ</th><th>Short</th><th>Problem</th><th>Total</th><th>Minutes</th><th>Page exits</th><th>Review</th></tr></thead><tbody>{list.map((r) => <tr key={r.id} className="go" onClick={() => open(r.id)}><td><b>{r.rank}</b></td><td>{r.name}</td><td>{r.studentId}</td><td>{r.mcq}</td><td>{r.short}</td><td>{r.problem}</td><td><b>{r.total}</b></td><td>{((r.submittedAt! - r.startedAt!) / 60000).toFixed(1)}</td><td>{r.exits}</td><td><Review r={r} /></td></tr>)}</tbody></table></div></>}
    {out.length > 0 && <p className="mute">Not ranked: {out.map((r) => `${r.name} (${LABEL[r.reviewStatus].toLowerCase()})`).join(", ")}.</p>}
    <h2>Reports</h2><div className="tbl"><table><tbody>{REPORTS.map(([id, n]) => <tr key={id}><td><b>{n}</b></td><td className="right"><span className="row" style={{ justifyContent: "end", flexWrap: "nowrap" }}><a className="btn sm" href={`/api/export?kind=${id}`}>Excel</a><a className="btn sm" href={`/api/export?kind=${id}&format=csv`}>CSV</a>{id === "merit" && <a className="btn sm" href="/admin/print" target="_blank">PDF</a>}</span></td></tr>)}</tbody></table></div>
    <p className="small mute">For one student's answer script and integrity report as PDF, open the participant and choose Print / PDF.</p>
    {sure && <Modal title="Publish results?" onClose={() => setSure(false)}><p>Every participant can then see their marks and rank. {list.length} ranked{out.length ? `, ${out.length} held back` : ""}.</p>{real.rows.some((r) => r.flagged && r.reviewStatus === "none") && <p className="msg warn">Some flagged participants have not been reviewed.</p>}<div className="row"><button className="btn" onClick={() => setSure(false)}>Not yet</button><button className="btn pri" disabled={busy} onClick={() => pub(true)}>Publish</button></div></Modal>}
  </>;
}

export function Questions({ d }: P) {
  const [data, setData] = useState<{ questions: any[]; locked: boolean } | null>(null), [err, setErr] = useState(""), [edit, setEdit] = useState<any>(null), [sec, setSec] = useState("mcq");
  const load = useCallback(() => act({ action: "questions" }, setErr).then((r) => r && setData(r)), []);
  useEffect(() => { load(); }, [load]);
  if (!data) return <p className={err ? "msg bad" : "mute"}>{err || "Loading…"}</p>;
  const slots = [...new Set(data.questions.filter((q) => q.section === sec).map((q) => q.slot))] as number[];
  return <>
    <p>Each slot has three versions with the same topic, difficulty and marks. Every participant gets one version from each slot, in random order.</p>
    {data.locked && <p className="msg warn">An attempt exists, so question text is locked. You can still correct an answer key, model answer or marking guide. MCQ marks are recalculated. To unlock before the real exam, reset the test accounts.</p>}
    <div className="row">{Object.entries(SECTION).map(([k, v]) => <button key={k} className={"btn sm" + (sec === k ? " pri" : "")} onClick={() => setSec(k)}>{v}</button>)}</div>
    {slots.map((s) => { const l = data.questions.filter((q) => q.slot === s); return <section key={s} className="card"><div className="row between"><h3 className="num">{s}. {l[0].topic}</h3><span className="small mute">{l[0].difficulty} · {l[0].marks} marks</span></div>
      {l.map((q) => <details key={q.id}><summary><span className="num">{q.variant}</span> · {q.prompt.slice(0, 110)}{q.prompt.length > 110 ? "…" : ""}</summary><div className="stack" style={{ padding: "10px 0 14px" }}><p className="pw">{q.prompt}</p>{q.code && <pre>{q.code}</pre>}{q.options?.map((o: string, i: number) => <p key={i} className={i === q.correct ? "msg ok" : "ans"}>{o}{i === q.correct ? " ✓" : ""}</p>)}<pre className="pw">{q.model_answer}</pre>{q.rubric && <p className="pw small">{q.rubric}</p>}<div><button className="btn sm" onClick={() => { setErr(""); setEdit(structuredClone(q)); }}>Edit</button></div></div></details>)}</section>; })}
    {edit && <Modal title={`Edit ${edit.slot}${edit.variant}`} onClose={() => setEdit(null)}>
      <label className="f">Question<textarea rows={5} disabled={data.locked} value={edit.prompt} onChange={(e) => setEdit({ ...edit, prompt: e.target.value })} /></label><label className="f">Code (optional)<textarea rows={5} disabled={data.locked} value={edit.code ?? ""} style={{ fontFamily: "monospace" }} onChange={(e) => setEdit({ ...edit, code: e.target.value })} /></label>
      {edit.options && <fieldset style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 8 }}><legend style={{ fontWeight: 600, marginBottom: 6 }}>Options. Select the correct one.</legend>{edit.options.map((o: string, i: number) => <div key={i} className="row" style={{ flexWrap: "nowrap" }}><input type="radio" name="c" aria-label={`Option ${i + 1} is correct`} checked={edit.correct === i} onChange={() => setEdit({ ...edit, correct: i })} style={{ width: 22, height: 22 }} /><input disabled={data.locked} value={o} aria-label={`Option ${i + 1}`} onChange={(e) => setEdit({ ...edit, options: edit.options.map((x: string, j: number) => (j === i ? e.target.value : x)) })} /></div>)}</fieldset>}
      <label className="f">{edit.options ? "Explanation" : "Model answer"}<textarea rows={5} value={edit.model_answer} onChange={(e) => setEdit({ ...edit, model_answer: e.target.value })} /></label>{!edit.options && <label className="f">Marking guide<textarea rows={4} value={edit.rubric ?? ""} onChange={(e) => setEdit({ ...edit, rubric: e.target.value })} /></label>}
      {err && <p className="msg bad">{err}</p>}<div className="row"><button className="btn" onClick={() => setEdit(null)}>Cancel</button><button className="btn pri" onClick={async () => { if (await act({ action: "saveQuestion", ...edit }, setErr)) { setEdit(null); load(); } }}>Save</button></div></Modal>}
  </>;
}

export function Activity({ test, open }: P) {
  const [ev, setEv] = useState<any[] | null>(null), [err, setErr] = useState(""), [t, setT] = useState("");
  useEffect(() => { let on = true; const go = () => act({ action: "activity", test }, setErr).then((r) => on && r && setEv(r.events)); go(); const id = setInterval(go, 8000); return () => { on = false; clearInterval(id); }; }, [test]);
  if (!ev) return <p className={err ? "msg bad" : "mute"}>{err || "Loading…"}</p>;
  const l = ev.filter((e) => !t || e.type === t);
  return <><p>Observed browser activity, newest first. It shows what the browser reported. It is not proof of misconduct.</p><select aria-label="Event type" style={{ width: "auto", justifySelf: "start" }} value={t} onChange={(e) => setT(e.target.value)}><option value="">All events</option>{Object.entries(EVENT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
    {!l.length ? <p className="mute">Nothing recorded.</p> : <div className="tbl"><table className="num"><thead><tr><th>Time</th><th>Name</th><th>Event</th><th>Duration</th><th>Question</th></tr></thead><tbody>{l.map((e) => <tr key={e.id} className="go" onClick={() => open(e.pid)}><td>{dhaka(e.departed_at)}</td><td>{e.name}</td><td>{EVENT[e.type]}</td><td>{e.returned_at ? (e.duration_ms ? dur(e.duration_ms) : "—") : <span className="tag warn">Away now</span>}{e.estimated && <span className="mute"> (est.)</span>}</td><td>{e.question ?? "—"}</td></tr>)}</tbody></table></div>}</>;
}

const toLocal = (t: string | null) => (t ? new Date(+new Date(t) + 6 * 3600_000).toISOString().slice(0, 16) : "");
export function Settings({ d, reload }: P) {
  const e = d.exam, [err, setErr] = useState(""), [ok, setOk] = useState(false);
  const [v, setV] = useState({ title: e.title, organizer: e.organizer, date: toLocal(e.opens_at).slice(0, 10), from: toLocal(e.opens_at).slice(11) || "10:00", to: toLocal(e.closes_at).slice(11) || "22:00", duration_min: e.duration_min, strong_at: e.strong_at, flag_at: e.flag_at, cancel_at: e.cancel_at, support: e.support, show_feedback: e.show_feedback });
  const set = (k: string) => (x: any) => { setOk(false); setV({ ...v, [k]: x.target.type === "checkbox" ? x.target.checked : x.target.value }); };
  const t = (h: string) => (v.date ? `${v.date}T${h}:00+06:00` : null);
  return <form className="stack" style={{ maxWidth: 720, gap: 22 }} onSubmit={async (x) => { x.preventDefault(); if (await act({ action: "saveSettings", ...v, opens_at: t(v.from), closes_at: t(v.to) }, setErr)) { setOk(true); reload(); } }}>
    <div className="form2"><label className="f">Examination name<input value={v.title} onChange={set("title")} required /></label><label className="f">Organizer<input value={v.organizer} onChange={set("organizer")} required /></label>
      <label className="f">Date<input type="date" value={v.date} onChange={set("date")} /></label><label className="f">Duration for each student (minutes)<input type="number" min={5} max={300} value={v.duration_min} onChange={set("duration_min")} /></label>
      <label className="f">Opens (Dhaka time)<input type="time" value={v.from} onChange={set("from")} required /></label><label className="f">Closes (Dhaka time)<input type="time" value={v.to} onChange={set("to")} required /></label>
      <label className="f">Stronger warning at page exit<input type="number" min={1} value={v.strong_at} onChange={set("strong_at")} /></label><label className="f">Flag for review at page exit<input type="number" min={1} value={v.flag_at} onChange={set("flag_at")} /></label><label className="f">Cancel the attempt at page exit (0 = never)<input type="number" min={0} value={v.cancel_at} onChange={set("cancel_at")} /></label></div>
    <label className="f">Support contact, shown on the front page<input value={v.support} onChange={set("support")} placeholder="WhatsApp number or email" /></label>
    <label className="row"><input type="checkbox" checked={v.show_feedback} onChange={set("show_feedback")} /> Show examiner feedback to students with their results</label>
    <p className="small mute">A new duration applies only to students who start after you save. The last starting time is the closing time minus the duration.</p>
    {err && <p className="msg bad" role="alert">{err}</p>}{ok && <p className="msg ok" role="status">Saved.</p>}<div><button className="btn pri">Save settings</button></div></form>;
}
export function Audit() {
  const [a, setA] = useState<any[] | null>(null), [err, setErr] = useState("");
  useEffect(() => { act({ action: "audit" }, setErr).then((r) => r && setA(r.audit)); }, []);
  if (!a) return <p className={err ? "msg bad" : "mute"}>{err || "Loading…"}</p>;
  return <div className="tbl"><table><thead><tr><th>Time</th><th>Administrator</th><th>Action</th><th>Details</th></tr></thead><tbody>{a.map((x) => <tr key={x.id}><td className="num">{dhaka(x.at, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</td><td>{x.actor}</td><td>{x.action}</td><td className="wr small">{Object.entries(x.detail).filter(([, v]) => v != null && v !== "").map(([k, v]) => `${k}: ${v}`).join(", ")}</td></tr>)}</tbody></table></div>;
}
