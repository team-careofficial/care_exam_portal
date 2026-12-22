import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { attemptDetail } from "@/lib/admin";
import { getExam } from "@/lib/exam";
import { allRows, rankingState, reviewLabel } from "@/lib/results";
import { EVENT } from "./events";
import { PrintButton } from "./button";

const d = (t: number | null, o: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit", second: "2-digit" }) => (t ? new Date(t).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", hour12: true, ...o }) : "—");
const s = (ms: number | null) => (ms == null ? "—" : `${Math.round(ms / 1000)} s`);

export default async function Print({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  if (!(await getSession("admin"))) redirect("/admin");
  const id = Number((await searchParams).id), e = await getExam();
  const Head = ({ t }: { t: string }) => <header className="stack" style={{ gap: 12, marginBottom: 18 }}><div className="row noprint"><PrintButton /></div>
    <div className="row between"><img src="/care.png" alt="Team C.A.R.E" height={46} /><div className="org"><img src="/science-spark.png" alt="" /><span>Organized by<b>{e.organizer}</b></span></div></div>
    <div><h1>{t}</h1><p className="mute">{e.title} · {d(+(e.opens_at ?? 0) || null, { day: "numeric", month: "long", year: "numeric" })}</p></div></header>;
  if (!id) {
    const rows = await allRows(), k = await rankingState(rows);
    return <main className="print"><Head t={`${k.state === "Provisional" ? "Provisional merit list" : "Merit list"}`} />
      <table className="num"><thead><tr>{["Rank", "Name", "Student ID", "MCQ", "Short", "Problem", "Total", "%"].map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>
        {rows.filter((r) => r.rank).sort((a, b) => a.rank! - b.rank! || a.studentId.localeCompare(b.studentId)).map((r) => <tr key={r.id}><td><b>{r.rank}</b></td><td>{r.name}</td><td>{r.studentId}</td><td>{r.mcq}</td><td>{r.short}</td><td>{r.problem}</td><td><b>{r.total}</b></td><td>{Math.round((r.total! / r.max!) * 1000) / 10}</td></tr>)}</tbody></table>
      <p className="mute" style={{ marginTop: 14 }}>Equal totals share the same rank. Prepared {d(Date.now(), { day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit" })}.</p></main>;
  }
  const { row: r, answers, events } = await attemptDetail(id);
  return <main className="print stack"><Head t="Answer script and integrity report" />
    <div><h2>{r.name}</h2><p className="num">{r.studentId}</p></div>
    <table className="num"><tbody>
      <tr><th>Total</th><td><b>{r.total ?? "Marking pending"}{r.total != null && ` / ${r.max}`}</b></td><th>Rank</th><td>{r.rank ?? "—"}</td></tr>
      <tr><th>MCQ / Short / Problem</th><td>{r.mcq ?? "—"} / {r.short ?? "—"} / {r.problem ?? "—"}</td><th>Status</th><td>{r.status}</td></tr>
      <tr><th>Started</th><td>{d(r.startedAt)}</td><th>Submitted</th><td>{d(r.submittedAt)}</td></tr>
      <tr><th>Page exits</th><td>{r.exits}</td><th>Total away / longest</th><td>{s(r.awayMs)} / {s(r.longestMs)}</td></tr>
      <tr><th>Focus losses / refreshes</th><td>{r.focusLosses} / {r.refreshes}</td><th>Interruptions / copy-paste / other sign-ins</th><td>{r.interruptions} / {r.clipboard} / {r.duplicates}</td></tr>
      <tr><th>Review status</th><td>{reviewLabel(r)}{r.reviewedBy && ` (${r.reviewedBy})`}</td><th>Review notes</th><td>{r.reviewNote || "—"}</td></tr></tbody></table>
    {events.length > 0 && <><h2>Activity timeline</h2><table className="num"><thead><tr>{["Event", "Left", "Returned", "Duration", "Question"].map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{events.map((v) => <tr key={v.id}><td>{EVENT[v.type]}</td><td>{d(v.departed_at)}</td><td>{v.duration_ms ? d(v.returned_at) : "—"}</td><td>{v.duration_ms ? `${s(v.duration_ms)} (${v.estimated ? "estimated" : "confirmed"})` : "—"}</td><td>{v.question ?? "—"}</td></tr>)}</tbody></table></>}
    <p className="mute">The timeline is browser-reported activity. It can be incomplete, has harmless causes too, and is not proof of misconduct.</p>
    <h2>Answers</h2>
    {answers.map((a) => <section className="card" key={a.pos}><div className="row between"><b className="num">{a.pos}. {a.topic}</b><b className="num">{a.score ?? "—"} / {a.marks}</b></div><p className="pw">{a.prompt}</p>{a.code && <pre>{a.code}</pre>}
      {a.section === "mcq" ? <><p>Answer: <b>{a.choice == null ? "Not answered" : a.options[a.choice]}</b></p>{a.choice !== a.correct && <p>Correct: {a.options[a.correct]}</p>}</> : <p className="pw ans">{a.answer.trim() || "Not answered"}</p>}{a.feedback && <p>Feedback: {a.feedback}</p>}</section>)}
  </main>;
}
