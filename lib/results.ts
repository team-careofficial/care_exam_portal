import { sql } from "./db";

/** Standard competition ranking: equal totals share a rank (1, 1, 3). Page exits never affect marks or rank. */
export function rankRows<T extends { total: number | null; rankable: boolean }>(rows: T[]) {
  const ok = rows.filter((r) => r.rankable && r.total != null);
  return new Map(ok.map((r) => [r, 1 + ok.filter((o) => o.total! > r.total!).length]));
}

export async function allRows(test = false) {
  await sql`select finalize_expired()`;
  const [ex] = await sql`select flag_at from exam`;
  const rows = await sql`
    select p.id, p.student_id, p.name, p.email, p.is_test, a.id as attempt_id, a.started_at, a.submitted_at, a.submit_kind, a.deadline, a.last_seen,
      a.current_q, a.review_status, a.review_note, a.reviewed_by, s.*, m.*
    from participants p left join attempts a on a.participant_id = p.id left join attempt_stats s on s.attempt_id = a.id
    left join lateral (select
      sum(aq.score) filter (where q.section='mcq')::float8 as mcq,
      sum(aq.score) filter (where q.section='short')::float8 as short,
      sum(aq.score) filter (where q.section='problem')::float8 as problem,
      sum(aq.score)::float8 as total, sum(q.marks)::float8 as max,
      count(*) filter (where a.submitted_at is not null and aq.score is null)::int as ungraded,
      count(*) filter (where aq.choice is not null or btrim(aq.answer) <> '')::int as answered, count(*)::int as qcount
      from attempt_questions aq join questions q on q.id = aq.question_id where aq.attempt_id = a.id) m on true
    where p.is_test = ${test} order by p.student_id`;
  const out = rows.map((r) => {
    const graded = !!r.submitted_at && r.ungraded === 0;
    return {
      id: r.id as number, studentId: r.student_id as string, name: r.name as string, email: r.email as string, attemptId: r.attempt_id as string | null,
      status: !r.attempt_id ? "Not started" : !r.submitted_at ? "Active" : r.submit_kind === "cancelled" ? "Cancelled" : r.submit_kind === "auto" ? "Auto-submitted" : "Submitted",
      startedAt: r.started_at ? +r.started_at : null, submittedAt: r.submitted_at ? +r.submitted_at : null, deadline: r.deadline ? +r.deadline : null,
      lastSeen: r.last_seen ? +r.last_seen : null, currentQ: r.current_q as number | null, answered: (r.answered ?? 0) as number, qcount: (r.qcount ?? 0) as number,
      mcq: r.submitted_at ? (r.mcq ?? 0) as number : null, short: graded ? (r.short ?? 0) as number : null, problem: graded ? (r.problem ?? 0) as number : null,
      total: graded ? r.total as number : null, max: r.max as number | null, ungraded: (r.ungraded ?? 0) as number, graded,
      exits: (r.exits ?? 0) as number, awayMs: (r.away_ms ?? 0) as number, longestMs: (r.longest_ms ?? 0) as number,
      focusLosses: (r.focus_losses ?? 0) as number, refreshes: (r.refreshes ?? 0) as number, interruptions: (r.interruptions ?? 0) as number,
      clipboard: (r.clipboard ?? 0) as number, duplicates: (r.duplicates ?? 0) as number, fullscreenExits: (r.fullscreen_exits ?? 0) as number,
      reviewStatus: (r.review_status ?? "none") as string, reviewNote: (r.review_note ?? "") as string, reviewedBy: r.reviewed_by as string | null,
      flagged: (r.exits ?? 0) >= ex.flag_at,
      rankable: graded && !["withheld", "disqualified"].includes(r.review_status), rank: null as number | null,
    };
  });
  const ranks = rankRows(out);
  for (const r of out) r.rank = ranks.get(r) ?? null;
  return out;
}
export type Row = Awaited<ReturnType<typeof allRows>>[number];

export const reviewLabel = (r: Row) =>
  r.reviewStatus === "none" ? (r.flagged ? "Requires review" : "—")
    : ({ cleared: "Cleared", concern: "Concern noted", withheld: "Withheld", disqualified: "Disqualified" } as Record<string, string>)[r.reviewStatus];

export async function rankingState(rows: Row[]) {
  const [e] = await sql`select published_at, closes_at from exam`;
  const closed = !!e.closes_at && +e.closes_at <= Date.now();
  const pending = rows.reduce((n, r) => n + r.ungraded, 0);
  const active = rows.filter((r) => r.status === "Active").length;
  const state = e.published_at ? "Published" : closed && !pending && !active ? "Final" : "Provisional";
  return { state, closed, pending, active, publishedAt: e.published_at ? +e.published_at : null };
}

export async function questionStats() {
  return sql`select q.slot, q.variant, q.section, q.topic, q.difficulty, q.marks::float8 as marks, q.prompt, count(aq.score)::int as n,
      avg(aq.score)::float8 as avg, count(*) filter (where aq.score = q.marks)::int as full_marks
    from questions q join attempt_questions aq on aq.question_id = q.id join attempts a on a.id = aq.attempt_id and a.submitted_at is not null
    join participants p on p.id = a.participant_id and not p.is_test
    group by q.id order by q.slot, q.variant`;
}
