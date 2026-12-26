import { randomInt, randomUUID } from "node:crypto";
import { sql, type Tx } from "./db";
import { fail } from "./auth";

export type Exam = {
  title: string; organizer: string; opens_at: Date | null; closes_at: Date | null; duration_min: number;
  strong_at: number; flag_at: number; cancel_at: number; publish_at: Date | null; winners: string[] | null; support: string; show_feedback: boolean; published_at: Date | null;
};
export const getExam = async (tx: Tx = sql) => (await tx<Exam[]>`select * from exam`)[0];

export function examStatus(e: Exam, now = Date.now()) {
  if (!e.opens_at || !e.closes_at || now < +e.opens_at) return "upcoming" as const;
  return now < +e.closes_at ? ("live" as const) : ("closed" as const);
}
export const lastStart = (e: Exam) => (e.closes_at ? new Date(+e.closes_at - e.duration_min * 60_000) : null);

export async function publicExam() {
  const e = await getExam();
  const [t] = await sql`select count(*)::int as n, coalesce(sum(m),0)::float8 as marks
    from (select slot, max(marks) as m from questions where active group by slot) s`;
  return {
    title: e.title, organizer: e.organizer, support: e.support, duration: e.duration_min,
    opensAt: e.opens_at?.toISOString() ?? null, closesAt: e.closes_at?.toISOString() ?? null,
    lastStart: lastStart(e)?.toISOString() ?? null, published: !!e.published_at,
    cancelAt: e.cancel_at, resultsAt: e.publish_at?.toISOString() ?? null, winners: e.winners,
    questions: t.n as number, marks: t.marks as number, now: Date.now(),
  };
}

const shuffle = <T,>(a: T[]) => {
  const x = [...a];
  for (let i = x.length - 1; i > 0; i--) { const j = randomInt(i + 1); [x[i], x[j]] = [x[j], x[i]]; }
  return x;
};

type Q = { id: number; section: string; slot: number; options: string[] | null };

/**
 * Every slot holds variants with the same topic, difficulty and marks. A student gets one variant per slot,
 * so sets differ but are equally hard. Of many random sets, we keep the one that shares least with sets already given.
 */
export function pickSet(all: Q[], given: Set<number>[]) {
  const slots = new Map<number, Q[]>();
  for (const q of all) slots.set(q.slot, [...(slots.get(q.slot) ?? []), q]);
  let best: Q[] = [], bestScore = Infinity;
  for (let i = 0; i < 300; i++) {
    const set = [...slots.values()].map((v) => v[randomInt(v.length)]);
    let max = 0, sum = 0;
    for (const g of given) { const n = set.filter((q) => g.has(q.id)).length; max = Math.max(max, n); sum += n * n; }
    const score = max * 1e4 + sum;
    if (score < bestScore) { bestScore = score; best = set; }
    if (!given.length) break;
  }
  return ["mcq", "short", "problem"].flatMap((s) => shuffle(best.filter((q) => q.section === s)));
}

export async function startAttempt(participantId: number) {
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(4107)`; // one start at a time: no double attempts, sets stay spread out
    const [p] = await tx`select is_test from participants where id = ${participantId}`;
    const [have] = await tx`select id from attempts where participant_id = ${participantId}`;
    if (have) return; // pressing Start twice is harmless
    const e = await getExam(tx);
    if (!p.is_test) {
      if (examStatus(e) !== "live") fail(403, "The examination is not open.");
      if (Date.now() > +lastStart(e)!) fail(403, "The last starting time has passed.");
    }
    const all = await tx<Q[]>`select id, section, slot, options from questions where active`;
    if (!all.length) fail(503, "The question paper is not ready.");
    const prev = await tx`select attempt_id, array_agg(question_id) as ids from attempt_questions group by attempt_id`;
    const set = pickSet(all, prev.map((r) => new Set<number>(r.ids)));
    const [a] = await tx`insert into attempts (participant_id, deadline)
      values (${participantId}, now() + make_interval(mins => ${e.duration_min})) returning id`;
    await tx`insert into attempt_questions ${tx(set.map((q, i) => ({
      attempt_id: a.id, pos: i + 1, question_id: q.id,
      opt_order: q.options ? shuffle(q.options.map((_, k) => k)) : null,
    })))}`;
  });
}

export async function loadStudent(participantId: number) {
  await sql`select finalize_expired()`;
  const [p] = await sql`select student_id, name, is_test from participants where id = ${participantId}`;
  const e = await getExam();
  const [a] = await sql`select a.*, counted_exits(a.id) as exits from attempts a where participant_id = ${participantId}`;
  const base = { student: { id: p.student_id as string, name: p.name as string, test: p.is_test as boolean }, exam: await publicExam(), now: Date.now() };
  if (!a) return { ...base, phase: "ready" as const };
  if (a.submitted_at) return { ...base, phase: "done" as const, submittedAt: +a.submitted_at, kind: a.submit_kind as string };
  const qs = await sql`select aq.pos, aq.opt_order, aq.choice, aq.answer, aq.flagged, aq.seq::float8 as seq,
      q.section, q.marks::float8 as marks, q.prompt, q.code, q.options
    from attempt_questions aq join questions q on q.id = aq.question_id where aq.attempt_id = ${a.id} order by aq.pos`;
  return {
    ...base, phase: "active" as const, attemptId: a.id as string, deadline: +a.deadline, exits: a.exits as number,
    strongAt: e.strong_at, flagAt: e.flag_at, cancelAt: e.cancel_at,
    // Only what the student may see. No question id, topic, difficulty, key, rubric or original option order.
    questions: qs.map((q) => ({
      pos: q.pos as number, section: q.section as string, marks: q.marks as number, prompt: q.prompt as string, code: q.code as string | null,
      options: q.opt_order ? (q.opt_order as number[]).map((i) => q.options[i] as string) : null,
      value: (q.opt_order ? (q.choice == null ? null : q.opt_order.indexOf(q.choice)) : q.answer) as string | number | null,
      flagged: q.flagged as boolean, seq: q.seq as number,
    })),
  };
}
export type StudentState = Awaited<ReturnType<typeof loadStudent>>;

const TYPES = new Set(["page_exit", "focus_loss", "refresh", "offline", "fullscreen_exit", "copy", "cut", "paste"]);
const INSTANT = new Set(["fullscreen_exit", "copy", "cut", "paste"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const int = (x: unknown, lo: number, hi: number) => (typeof x === "number" && Number.isFinite(x) ? Math.min(hi, Math.max(lo, Math.round(x))) : null);

/** Heartbeat, autosave and activity log in one request. The server clock decides everything. */
export async function sync(participantId: number, body: any) {
  return sql.begin(async (tx) => {
    const [a] = await tx`select id, started_at, deadline, submitted_at, last_seen, clock_timestamp() as now
      from attempts where participant_id = ${participantId} for update`;
    if (!a || a.id !== body.attemptId) fail(404, "Attempt not found.");
    const now = +a.now;
    if (!a.submitted_at && now >= +a.deadline) { await tx`select close_attempt(${a.id}, 'auto')`; a.submitted_at = a.deadline; }
    if (a.submitted_at) return { now, submitted: true, deadline: +a.deadline, saved: [], exits: 0 };

    const events = (Array.isArray(body.events) ? body.events : []).slice(0, 60);
    let explained = false;
    const [{ n }] = await tx`select count(*)::int as n from events where attempt_id = ${a.id}`;
    if (n < 3000) for (const ev of events) {
      if (!ev || !TYPES.has(ev.type) || !UUID.test(ev.id)) continue;
      const dep = int(ev.departed, +a.started_at, now); if (dep == null) continue;
      const ret = INSTANT.has(ev.type) ? dep : ev.returned == null ? null : int(ev.returned, dep, now);
      if (!INSTANT.has(ev.type)) explained = true;
      const source = String(ev.source ?? "").replace(/[^\w ,+-]/g, "").slice(0, 80);
      const dur = ret == null ? null : ret - dep;
      await tx`insert into events (id, attempt_id, type, source, departed_at, returned_at, duration_ms, estimated, question, remaining_s)
        values (${ev.id}, ${a.id}, ${ev.type}, ${source}, ${new Date(dep)}, ${ret == null ? null : new Date(ret)}, ${dur},
          ${!!ev.estimated}, ${int(ev.q, 1, 500)}, ${Math.max(0, Math.round((+a.deadline - dep) / 1000))})
        on conflict (id) do update set returned_at = excluded.returned_at, duration_ms = excluded.duration_ms, estimated = excluded.estimated,
          source = excluded.source,
          type = case when excluded.type = 'refresh' and coalesce(excluded.duration_ms, 0) > 60000 then events.type else excluded.type end
        where events.attempt_id = ${a.id} and events.returned_at is null and excluded.returned_at is not null`;
    }
    const [{ gone }] = await tx`select cancel_if_left(${a.id}) as gone`;
    if (gone) return { now, submitted: true, deadline: +a.deadline, saved: [], exits: 0 };
    // Silence with no explanation from the browser is recorded by the server itself.
    if (now - +a.last_seen > 45_000 && !explained) {
      const [open] = await tx`select 1 from events where attempt_id = ${a.id} and type <> 'heartbeat_gap'
        and coalesce(returned_at, now()) >= ${a.last_seen} and duration_ms is distinct from 0 limit 1`;
      if (!open) await tx`insert into events (id, attempt_id, type, source, departed_at, returned_at, duration_ms, estimated, remaining_s)
        values (${randomUUID()}, ${a.id}, 'heartbeat_gap', 'server heartbeat', ${a.last_seen}, ${a.now}, ${now - +a.last_seen}, true,
          ${Math.round((+a.deadline - +a.last_seen) / 1000)})`;
    }

    const saved: { pos: number; seq: number }[] = [];
    for (const x of (Array.isArray(body.answers) ? body.answers : []).slice(0, 100)) {
      const pos = int(x?.pos, 1, 500), seq = int(x?.seq, 1, Number.MAX_SAFE_INTEGER);
      if (!pos || !seq) continue;
      const text = typeof x.v === "string" ? x.v.slice(0, 6000).replace(/\u0000/g, "") : "";
      const choice = typeof x.v === "number" && Number.isInteger(x.v) && x.v >= 0 && x.v < 20 ? x.v + 1 : null;
      await tx`update attempt_questions set
          choice = case when opt_order is null then null else opt_order[${choice}::int] end,
          answer = case when opt_order is null then ${text} else '' end,
          flagged = ${x.f === true}, seq = ${seq}, answered_at = now()
        where attempt_id = ${a.id} and pos = ${pos} and seq < ${seq}`;
      saved.push({ pos, seq });
    }
    await tx`update attempts set last_seen = clock_timestamp(), current_q = ${int(body.q, 1, 500) ?? 1} where id = ${a.id}`;
    const [s] = await tx`select counted_exits(${a.id}) as exits`;
    return { now, submitted: false, deadline: +a.deadline, saved, exits: s.exits as number };
  });
}

export async function submit(participantId: number) {
  const [a] = await sql`select id, submitted_at, deadline <= clock_timestamp() as late from attempts where participant_id = ${participantId}`;
  if (!a) fail(404, "Attempt not found.");
  await sql`select close_attempt(${a.id}, ${a.late ? "auto" : "manual"})`; // no effect if already submitted
  return { ok: true };
}

export async function logDuplicate(participantId: number) {
  await sql`insert into events (id, attempt_id, type, source, departed_at, returned_at, duration_ms, question, remaining_s)
    select gen_random_uuid(), id, 'duplicate_session', 'second sign-in', now(), now(), 0, current_q, extract(epoch from deadline - now())
    from attempts where participant_id = ${participantId} and submitted_at is null and deadline > now()`;
}
