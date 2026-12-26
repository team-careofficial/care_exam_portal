import { sql } from "./db";
import { fail, hashCode, newCode } from "./auth";
import { getExam } from "./exam";
import { allRows, rankingState } from "./results";

const str = (x: unknown, max: number, label: string, need = false) => {
  const s = typeof x === "string" ? x.trim() : "";
  if (need && !s) fail(400, `${label} is required.`);
  if (s.length > max) fail(400, `${label} is too long.`);
  return s;
};
const num = (x: unknown, lo: number, hi: number, label: string) => {
  const n = Number(x);
  if (x === "" || x == null || !Number.isFinite(n) || n < lo || n > hi) fail(400, `${label} must be between ${lo} and ${hi}.`);
  return n;
};
const log = (actor: string, action: string, detail: object = {}) =>
  sql`insert into audit (actor, action, detail) values (${actor}, ${action}, ${sql.json(detail as any)})`;
const notPublished = async () => { if ((await getExam()).published_at) fail(409, "Results are published. Unpublish them first."); };

export async function attemptDetail(participantId: number) {
  const [p] = await sql`select is_test from participants where id = ${participantId}`;
  if (!p) fail(404, "Participant not found.");
  const row = (await allRows(p.is_test)).find((r) => r.id === participantId)!;
  if (!row.attemptId) return { row, answers: [], events: [] };
  const answers = await sql`select aq.pos, aq.question_id, q.section, q.topic, q.difficulty, q.slot, q.variant, q.marks::float8 as marks, q.prompt, q.code,
      q.options, q.correct, q.model_answer, q.rubric, aq.choice, aq.answer, aq.score::float8 as score, aq.feedback, aq.graded_by
    from attempt_questions aq join questions q on q.id = aq.question_id where aq.attempt_id = ${row.attemptId} order by aq.pos`;
  const events = await sql`select id, type, source, departed_at, returned_at, duration_ms, estimated, question, remaining_s
    from events where attempt_id = ${row.attemptId} order by departed_at, received_at`;
  return { row, answers: [...answers] as any[], events: events.map((e) => ({ ...e, departed_at: +e.departed_at, returned_at: e.returned_at ? +e.returned_at : null })) as any[] };
}

type H = (b: any, actor: string) => Promise<unknown>;
export const actions: Record<string, H> = {
  async overview(b) {
    const rows = await allRows(b.test === true);
    return { rows, ranking: await rankingState(rows), exam: await getExam(), now: Date.now() };
  },
  detail: (b) => attemptDetail(num(b.id, 1, 1e9, "Participant")),

  async questions() {
    const [{ n }] = await sql`select count(*)::int as n from attempts`;
    return { questions: await sql`select id, section, slot, variant, topic, difficulty, marks::float8 as marks, prompt, code, options, correct, model_answer, rubric, active
      from questions order by slot, variant`, locked: n > 0 };
  },
  async saveQuestion(b, actor) {
    await notPublished();
    const id = num(b.id, 1, 1e9, "Question");
    const [q] = await sql`select * from questions where id = ${id}`;
    if (!q) fail(404, "Question not found.");
    const model = str(b.model_answer, 6000, "Model answer", true);
    const rubric = str(b.rubric, 4000, "Rubric") || null;
    const correct = q.section === "mcq" ? num(b.correct, 0, q.options.length - 1, "Correct option") : null;
    await sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(4107)`;
      const [{ n }] = await tx`select count(*)::int as n from attempts`;
      if (!n) {
        const prompt = str(b.prompt, 4000, "Question", true), code = str(b.code, 4000, "Code") || null;
        let options = null;
        if (q.section === "mcq") {
          options = (Array.isArray(b.options) ? b.options : []).map((o: unknown) => str(o, 400, "Option", true));
          if (options.length !== q.options.length || new Set(options).size !== options.length) fail(400, "Options must all be filled in and different.");
        }
        await tx`update questions set prompt = ${prompt}, code = ${code}, options = ${options ? tx.json(options) : null} where id = ${id}`;
      }
      await tx`update questions set model_answer = ${model}, rubric = ${rubric}, correct = ${correct} where id = ${id}`;
      if (n && correct !== q.correct)
        await tx`select grade_attempt(a.id) from attempts a join attempt_questions aq on aq.attempt_id = a.id where aq.question_id = ${id} and a.submitted_at is not null`;
    });
    await log(actor, "Question edited", { slot: q.slot, variant: q.variant, ...(correct !== q.correct ? { correctFrom: q.correct, correctTo: correct } : {}) });
  },

  async grading(b) {
    // Student names are hidden here so marking is fair.
    const rows = await sql`select aq.attempt_id, aq.pos, q.id as question_id, q.slot, q.variant, q.section, q.topic, q.marks::float8 as marks, q.prompt, q.code, q.model_answer, q.rubric,
        aq.answer, aq.score::float8 as score, aq.feedback, aq.graded_by, p.student_id
      from attempt_questions aq join questions q on q.id = aq.question_id join attempts a on a.id = aq.attempt_id join participants p on p.id = a.participant_id
      where q.section <> 'mcq' and a.submitted_at is not null and btrim(aq.answer) <> '' and p.is_test = ${b.test === true}
      order by q.slot, q.variant, md5(a.id::text)`;
    return { rows };
  },
  async grade(b, actor) {
    await notPublished();
    const pos = num(b.pos, 1, 500, "Question");
    const feedback = str(b.feedback, 1000, "Feedback");
    await sql.begin(async (tx) => {
      const [r] = await tx`select aq.score::float8 as score, q.marks::float8 as marks, q.section, a.submitted_at, p.student_id, aq.answer from attempt_questions aq
        join questions q on q.id = aq.question_id join attempts a on a.id = aq.attempt_id join participants p on p.id = a.participant_id
        where aq.attempt_id::text = ${String(b.attemptId)} and aq.pos = ${pos} for update of aq`;
      if (!r) fail(404, "Answer not found.");
      if (r.section === "mcq") fail(400, "MCQs are marked automatically. Correct the answer key instead.");
      if (!r.submitted_at) fail(409, "This examination is still in progress.");
      if (!r.answer.trim()) fail(400, "A blank answer always gets 0.");
      const score = num(b.score, 0, r.marks, "Marks");
      if (Math.round(score * 4) !== score * 4) fail(400, "Use steps of 0.25.");
      await tx`update attempt_questions set score = ${score}, feedback = ${feedback}, graded_by = ${actor}, graded_at = now()
        where attempt_id::text = ${String(b.attemptId)} and pos = ${pos}`;
      await tx`insert into audit (actor, action, detail) values (${actor}, ${r.score == null ? "Answer marked" : "Mark changed"}, ${tx.json({ student: r.student_id, question: pos, from: r.score, to: score })})`;
    });
  },

  async review(b, actor) {
    const status = String(b.status), note = str(b.note, 2000, "Note");
    if (!["none", "cleared", "concern", "withheld", "disqualified"].includes(status)) fail(400, "Unknown status.");
    if (["withheld", "disqualified", "concern"].includes(status) && note.length < 10) fail(400, "Write the reason first (at least 10 characters).");
    const [a] = await sql`update attempts a set review_status = ${status}, review_note = ${note}, reviewed_by = ${actor}, reviewed_at = now()
      from participants p where p.id = a.participant_id and p.id = ${num(b.id, 1, 1e9, "Participant")} returning p.student_id`;
    if (!a) fail(404, "This participant has not started.");
    await log(actor, "Integrity review", { student: a.student_id, status, note });
  },

  async giveTime(b, actor) {
    await notPublished();
    const mins = num(b.minutes, 1, 120, "Minutes"), reason = str(b.reason, 500, "Reason", true), id = num(b.id, 1, 1e9, "Participant");
    await sql.begin(async (tx) => {
      const [a] = await tx`select a.id, a.submitted_at, p.student_id from attempts a join participants p on p.id = a.participant_id where p.id = ${id} for update of a`;
      if (!a) fail(404, "This participant has not started.");
      await tx`update attempts set deadline = (case when submitted_at is null then greatest(deadline, now()) else now() end) + make_interval(mins => ${mins}),
        exits_forgiven = (select count(*) from events where attempt_id = ${a.id} and type = 'page_exit'),
        review_status = case when submit_kind = 'cancelled' then 'none' else review_status end, review_note = case when submit_kind = 'cancelled' then '' else review_note end,
        submitted_at = null, submit_kind = null, last_seen = now() where id = ${a.id}`;
      await tx`update attempt_questions set score = null, graded_by = null where attempt_id = ${a.id} and graded_by = 'system'`;
      await tx`insert into audit (actor, action, detail) values (${actor}, ${a.submitted_at ? "Attempt reopened" : "Extra time given"}, ${tx.json({ student: a.student_id, minutes: mins, reason })})`;
    });
  },
  async endAttempt(b, actor) {
    const reason = str(b.reason, 500, "Reason", true);
    const [a] = await sql`select a.id, p.student_id from attempts a join participants p on p.id = a.participant_id where p.id = ${num(b.id, 1, 1e9, "Participant")} and a.submitted_at is null`;
    if (!a) fail(409, "This attempt is not active.");
    await sql`select close_attempt(${a.id}, 'manual')`;
    await log(actor, "Attempt ended by administrator", { student: a.student_id, reason });
  },
  async resetTest(b, actor) {
    const r = await sql`delete from attempts a using participants p where p.id = a.participant_id and p.is_test and p.id = ${num(b.id, 1, 1e9, "Participant")} returning p.student_id`;
    if (!r.length) fail(400, "Only test accounts with an attempt can be reset.");
    await log(actor, "Test account reset", { student: r[0].student_id });
  },

  async addParticipant(b, actor) {
    const sid = str(b.studentId, 30, "Student ID", true).toUpperCase(), name = str(b.name, 120, "Name", true), email = str(b.email, 200, "Email");
    if (!/^[A-Z0-9-]+$/.test(sid)) fail(400, "Student ID can use only letters, numbers and dashes.");
    const code = newCode(sid);
    const r = await sql`insert into participants (student_id, name, email, code_hash) values (${sid}, ${name}, ${email}, ${hashCode(code)}) on conflict do nothing returning id`;
    if (!r.length) fail(409, "This Student ID already exists.");
    await log(actor, "Participant added", { student: sid });
    return { code, studentId: sid };
  },
  async editParticipant(b, actor) {
    const [p] = await sql`update participants set name = ${str(b.name, 120, "Name", true)}, email = ${str(b.email, 200, "Email")} where id = ${num(b.id, 1, 1e9, "Participant")} returning student_id`;
    if (!p) fail(404, "Participant not found.");
    await log(actor, "Participant edited", { student: p.student_id });
  },
  async removeParticipant(b, actor) {
    const id = num(b.id, 1, 1e9, "Participant");
    const r = await sql`delete from participants p where id = ${id} and not exists (select 1 from attempts where participant_id = p.id) returning student_id`;
    if (!r.length) fail(409, "A participant who has started cannot be removed.");
    await log(actor, "Participant removed", { student: r[0].student_id });
  },
  async newAccessCode(b, actor) {
    const id = num(b.id, 1, 1e9, "Participant");
    const [s] = await sql`select student_id from participants where id = ${id}`;
    if (!s) fail(404, "Participant not found.");
    const code = newCode(s.student_id);
    const [p] = await sql`update participants set code_hash = ${hashCode(code)} where id = ${id} returning student_id`;
    if (!p) fail(404, "Participant not found.");
    await sql`delete from sessions where participant_id = ${id}`;
    await log(actor, "New unique ID created", { student: p.student_id });
    return { code, studentId: p.student_id };
  },

  async saveSettings(b, actor) {
    const e = await getExam();
    const date = (x: unknown) => { if (!x) return null; const d = new Date(String(x)); if (isNaN(+d)) fail(400, "Invalid date."); return d; };
    const opens = date(b.opens_at), closes = date(b.closes_at), dur = num(b.duration_min, 5, 300, "Duration");
    if (!opens !== !closes) fail(400, "Set both the opening and the closing time.");
    if (opens && closes && +closes - +opens < dur * 60_000) fail(400, "The window must be at least as long as the examination.");
    if (e.published_at && (+(closes ?? 0) !== +(e.closes_at ?? 0))) fail(409, "Results are published. Unpublish them first.");
    await sql`update exam set title = ${str(b.title, 120, "Title", true)}, organizer = ${str(b.organizer, 120, "Organizer", true)}, opens_at = ${opens}, closes_at = ${closes},
      duration_min = ${Math.round(dur)}, strong_at = ${Math.round(num(b.strong_at, 1, 100, "Stronger warning"))}, flag_at = ${Math.round(num(b.flag_at, 1, 100, "Review flag"))}, cancel_at = ${Math.round(num(b.cancel_at ?? e.cancel_at, 0, 100, "Cancel limit"))},
      support = ${str(b.support, 300, "Support contact")}, show_feedback = ${b.show_feedback === true}`;
    await log(actor, "Settings changed", { opens, closes, duration: dur });
  },
  async publish(b, actor) {
    if (b.on !== true) { await sql`update exam set published_at = null, publish_at = null`; await log(actor, "Results unpublished"); return; }
    const s = await rankingState(await allRows());
    if (!s.closed) fail(409, "The examination window has not closed yet.");
    if (s.active) fail(409, `${s.active} participant(s) are still writing.`);
    if (s.pending) fail(409, `${s.pending} written answer(s) are not marked yet.`);
    await sql`update exam set published_at = now()`;
    await log(actor, "Results published");
  },
  async activity(b) {
    return { events: await sql`select e.id, e.type, e.source, e.departed_at, e.duration_ms, e.returned_at, e.estimated, e.question, p.student_id, p.name, p.id as pid
      from events e join attempts a on a.id = e.attempt_id join participants p on p.id = a.participant_id where p.is_test = ${b.test === true} order by e.departed_at desc limit 1000` };
  },
  audit: async () => ({ audit: await sql`select id::int, at, actor, action, detail from audit order by id desc limit 500` }),
};
