import { sql } from "./db";
import { getExam } from "./exam";
import { allRows } from "./results";

export async function studentResult(participantId: number) {
  const e = await getExam();
  const [p] = await sql`select student_id, name, is_test from participants where id = ${participantId}`;
  const base = { student: { id: p.student_id as string, name: p.name as string }, title: e.title, organizer: e.organizer, winners: !!e.winners };
  if (!e.published_at) return { ...base, state: "waiting" as const };
  const rows = await allRows(p.is_test);
  const r = rows.find((x) => x.id === participantId)!;
  if (!r.attemptId) return { ...base, state: "absent" as const };
  if (r.reviewStatus === "withheld" || r.reviewStatus === "disqualified") return { ...base, state: r.reviewStatus as "withheld" | "disqualified" };
  if (!r.graded) return { ...base, state: "waiting" as const };
  const parts = await sql`select q.section, sum(aq.score)::float8 as score, sum(q.marks)::float8 as max from attempt_questions aq
    join questions q on q.id = aq.question_id where aq.attempt_id = ${r.attemptId} group by q.section`;
  const feedback = e.show_feedback
    ? await sql`select aq.pos, aq.score::float8 as score, q.marks::float8 as marks, aq.feedback from attempt_questions aq join questions q on q.id = aq.question_id
        where aq.attempt_id = ${r.attemptId} and aq.feedback <> '' order by aq.pos` : [];
  const order = ["mcq", "short", "problem"];
  return { ...base, state: "ready" as const, total: r.total!, max: r.max!, rank: r.rank, of: rows.filter((x) => x.rank).length, status: r.status,
    parts: [...parts].sort((a, b) => order.indexOf(a.section) - order.indexOf(b.section)) as unknown as { section: string; score: number; max: number }[],
    feedback: [...feedback] as unknown as { pos: number; score: number; marks: number; feedback: string }[] };
}
