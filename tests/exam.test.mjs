// End-to-end API tests. They erase attempts, so they only run against a local database.
//   DATABASE_URL=postgresql://...@127.0.0.1/... BASE_URL=http://localhost:3000 ADMIN_PASSWORD=... npm test
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import postgres from "postgres";
import { scryptSync, randomUUID } from "node:crypto";

const DB = process.env.DATABASE_URL ?? "", BASE = process.env.BASE_URL ?? "http://localhost:3000";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(DB)) throw new Error("Tests run only against a local database.");
const sql = postgres(DB, { onnotice() {} });
const hash = (c) => "ab12:" + scryptSync(c.replace(/\W/g, ""), "ab12", 32).toString("hex");
const N = 22, CODE = "TSTA-BCDE", H = hash(CODE), ids = Array.from({ length: N }, (_, i) => `ZZ${String(i + 1).padStart(3, "0")}`);

class Client {
  jar = {};
  async call(path, body, headers = {}) {
    const r = await fetch(BASE + path, { method: "POST", headers: { "Content-Type": "application/json", Origin: BASE, Cookie: Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join("; "), ...headers }, body: JSON.stringify(body) });
    for (const c of r.headers.getSetCookie()) { const [k, v] = c.split(";")[0].split("="); this.jar[k] = v; this.last = c; }
    const text = await r.text(); let j; try { j = JSON.parse(text); } catch { j = {}; }
    return { status: r.status, j, text };
  }
  login(id, code = CODE) { return this.call("/api/login", { studentId: id, code }); }
  ex(b) { return this.call("/api/exam", b); }
  ad(b) { return this.call("/api/admin", b); }
}
const admin = new Client(), st = ids.map(() => new Client()), states = [];
const windowOpen = (from = -60, to = 600) => sql`update exam set opens_at = now() + make_interval(mins => ${from}), closes_at = now() + make_interval(mins => ${to}), duration_min = 30, published_at = null, strong_at = 2, flag_at = 3, cancel_at = 0, publish_at = null, winners = null`;
let saved, hidden;

before(async () => {
  [saved] = await sql`select * from exam`;
  await sql`delete from attempts`; await sql`delete from throttle`;
  hidden = await sql`update participants set is_test = true where not is_test and student_id not like 'ZZ%' returning id`;
  if (!(await sql`select 1 from questions limit 1`).length) {
    let slot = 0;
    for (const [section, n, marks] of [["mcq", 20, 2], ["short", 6, 5], ["problem", 4, 7.5]]) for (let i = 0; i < n; i++) { slot++; for (const v of "ABC")
      await sql`insert into questions (section, slot, variant, topic, difficulty, marks, prompt, options, correct, model_answer) values (${section}, ${slot}, ${v}, 'Sample', 'easy', ${marks}, ${`Sample ${slot}${v}`}, ${section === "mcq" ? sql.json(["right", "w1", "w2", "w3"]) : null}, ${section === "mcq" ? 0 : null}, 'KEY-SECRET')`; }
  }
  for (const id of ids) await sql`insert into participants (student_id, name, code_hash) values (${id}, ${"Demo " + id}, ${H}) on conflict do nothing`;
});
after(async () => {
  await sql`delete from attempts`; await sql`delete from participants where student_id like 'ZZ%'`;
  if (hidden.length) await sql`update participants set is_test = false where id = any(${hidden.map((r) => r.id)})`;
  const { id, ...e } = saved; await sql`update exam set ${sql(e)}`; await sql`delete from audit`; await sql`delete from sessions`; await sql`delete from throttle`; await sql.end();
});

test("sign-in: wrong code refused, cross-site blocked, brute force limited", async () => {
  const c = new Client();
  assert.equal((await c.login(ids[0], "AAAA-AAAA")).status, 401);
  assert.equal((await c.login("NOBODY")).status, 401);
  assert.equal((await c.call("/api/login", { studentId: ids[0], code: CODE }, { Origin: "https://evil.example" })).status, 403);
  for (let i = 0; i < 12; i++) await c.login("BRUTE1", "AAAA-AAA" + "ABCDEFGHJKLM"[i]);
  assert.equal((await c.login("BRUTE1")).status, 429);
  const { names } = (await c.call("/api/names", {})).j; const n = names.find((x) => x.name === "Demo " + ids[1]);
  assert.deepEqual(Object.keys(n).sort(), ["id", "name"]); // no student ID or email in the public list
  assert.equal((await c.call("/api/login", { participant: n.id, code: ids[1] })).status, 400);
  assert.equal((await c.call("/api/login", { participant: n.id, code: "tsta bcde" })).status, 200);
  await c.call("/api/logout", {});
  assert.equal((await new Client().login("' or 1=1 --")).status, 401);
});

test("exam cannot start before opening, after the last start time, or without agreement", async () => {
  await windowOpen(10, 600); await st[0].login(ids[0]);
  assert.match(st[0].last, /HttpOnly/i);
  assert.equal((await st[0].ex({ action: "start", agree: true })).status, 403);
  await windowOpen(-600, 29);
  assert.equal((await st[0].ex({ action: "start", agree: true })).status, 403);
  await windowOpen();
  assert.equal((await st[0].ex({ action: "start" })).status, 400);
});

test("22 students start together; one attempt each even with double clicks", async () => {
  await Promise.all(st.map((c, i) => c.login(ids[i])));
  const r = await Promise.all(st.flatMap((c) => [c.ex({ action: "start", agree: true }), c.ex({ action: "start", agree: true })]));
  assert.ok(r.every((x) => x.status === 200), JSON.stringify(r.find((x) => x.status !== 200)?.j));
  st.forEach((_, i) => { states[i] = r[i * 2].j; assert.equal(r[i * 2].j.attemptId, r[i * 2 + 1].j.attemptId); });
  assert.equal((await sql`select count(*)::int as n from attempts`)[0].n, N);
});

test("sets: 30 questions, 100 marks, one per slot, different for everyone", async () => {
  const rows = await sql`select attempt_id, array_agg(question_id order by question_id) as q, count(distinct q.slot)::int as slots, sum(q.marks)::float8 as marks from attempt_questions aq join questions q on q.id = aq.question_id group by attempt_id`;
  let max = 0, sum = 0, n = 0;
  for (const r of rows) { assert.equal(r.slots, 30); assert.equal(r.q.length, 30); assert.equal(r.marks, 100); }
  for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) { const s = new Set(rows[i].q), k = rows[j].q.filter((x) => s.has(x)).length; max = Math.max(max, k); sum += k; n++; }
  console.log(`   shared questions between two students: average ${(sum / n).toFixed(1)}, most ${max} of 30`);
  assert.ok(max < 20);
});

test("answer key never reaches the student", async () => {
  const { text } = await st[0].ex({ action: "state" });
  for (const w of ["correct", "model_answer", "rubric", "opt_order", "question_id", "difficulty", "variant", "KEY-SECRET"]) assert.ok(!text.includes(`"${w}"`) && !text.includes("KEY-SECRET"), w);
  for (const { model_answer } of await sql`select model_answer from questions`) assert.ok(!text.includes(JSON.stringify(model_answer).slice(1, -1)));
  for (const a of ["questions", "grading", "overview", "detail"]) assert.equal((await st[0].ad({ action: a, id: 1 })).status, 401);
  assert.equal((await fetch(BASE + "/api/export?kind=questions", { headers: { Cookie: `care_a=${st[0].jar.care_s}` } })).status, 401);
});

test("paper and option order survive a refresh and a new device; old device is signed out", async () => {
  const again = (await st[1].ex({ action: "state" })).j;
  assert.deepEqual(again.questions, states[1].questions); assert.equal(again.deadline, states[1].deadline);
  const phone = new Client(); await phone.login(ids[1]);
  assert.deepEqual((await phone.ex({ action: "state" })).j.questions, states[1].questions);
  assert.equal((await st[1].ex({ action: "state" })).status, 401);
  assert.equal((await sql`select count(*)::int as n from events where type = 'duplicate_session'`)[0].n, 1);
  st[1] = phone;
});

test("autosave: newest answer wins, late packets ignored, other attempts untouchable", async () => {
  const a = states[2].attemptId, s = (seq, v) => st[2].ex({ action: "sync", attemptId: a, q: 1, answers: [{ pos: 1, v, f: true, seq }] });
  await s(1000, 2); await s(500, 0);
  const q = (await st[2].ex({ action: "state" })).j.questions[0];
  assert.equal(q.value, 2); assert.equal(q.flagged, true);
  assert.equal((await st[2].ex({ action: "sync", attemptId: states[3].attemptId, answers: [{ pos: 1, v: 1, seq: 9e12 }] })).status, 404);
});

test("page exits: open and closed events merge, single exit stays visible, times are clamped", async () => {
  const c = st[4], a = states[4].attemptId, now = (await c.ex({ action: "sync", attemptId: a })).j.now, id = randomUUID();
  await sql`update attempts set started_at = started_at - interval '5 minutes' where id = ${a}`;
  const ev = (x) => c.ex({ action: "sync", attemptId: a, q: 3, events: [x] });
  const e = { id, type: "page_exit", source: "visibilitychange", departed: now - 43000, returned: null, q: 3 };
  assert.equal((await ev(e)).j.exits, 0); // still open: it may be a refresh
  await ev({ ...e, returned: now - 1000 }); await ev({ ...e, returned: now - 1000 });
  await ev({ ...e, id: randomUUID(), type: "hacked" });
  const [r] = await sql`select * from attempt_stats where attempt_id = ${a}`;
  assert.equal(r.exits, 1); assert.ok(Math.abs(r.away_ms - 42000) < 5);
  await ev({ ...e, id: randomUUID(), departed: now - 9e9, returned: now + 9e9 });
  const [m] = await sql`select max(duration_ms) as d from events where attempt_id = ${a}`; assert.ok(m.d < 400_000);
});

test("silence without explanation is logged by the server", async () => {
  await sql`update attempts set last_seen = now() - interval '2 minutes', started_at = now() - interval '4 minutes' where id = ${states[5].attemptId}`;
  await st[5].ex({ action: "sync", attemptId: states[5].attemptId });
  const [e] = await sql`select * from events where attempt_id = ${states[5].attemptId}`;
  assert.equal(e.type, "heartbeat_gap"); assert.equal(e.estimated, true); assert.ok(e.duration_ms > 115_000);
});

const answerAll = async (i, right) => {
  const key = Object.fromEntries((await sql`select pos, array_position(opt_order, q.correct) - 1 as d, q.section from attempt_questions aq join questions q on q.id = aq.question_id where attempt_id = ${states[i].attemptId}`).map((r) => [r.pos, r]));
  let k = 0;
  return states[i].questions.map((q) => ({ pos: q.pos, f: false, seq: Date.now(), v: q.section === "mcq" ? (k++ < right ? key[q.pos].d : (key[q.pos].d + 1) % 4) : "My answer; use a driver" }));
};
test("everyone submits at once; submitting twice is harmless; no edits afterwards", async () => {
  const jobs = await Promise.all(st.map(async (c, i) => (i === 6 ? null : { c, b: { action: "submit", attemptId: states[i].attemptId, q: 30, answers: await answerAll(i, i % 21), events: [] } })));
  const r = await Promise.all(jobs.filter(Boolean).flatMap(({ c, b }) => [c.ex(b), c.ex(b)]));
  assert.ok(r.every((x) => x.status === 200));
  const [{ n }] = await sql`select count(*)::int as n from attempts where submit_kind = 'manual'`; assert.equal(n, N - 1);
  const late = await st[0].ex({ action: "sync", attemptId: states[0].attemptId, answers: [{ pos: 1, v: 0, f: false, seq: 9e12 }] });
  assert.equal(late.j.submitted, true); assert.equal(late.j.saved.length, 0);
  const s = await sql`select p.student_id, sum(aq.score) filter (where q.section='mcq')::int as m, count(*) filter (where aq.score is null)::int as u from attempts a join participants p on p.id = a.participant_id join attempt_questions aq on aq.attempt_id = a.id join questions q on q.id = aq.question_id where a.submit_kind = 'manual' group by 1`;
  for (const x of s) { assert.equal(x.m, (ids.indexOf(x.student_id) % 21) * 2); assert.equal(x.u, 10); }
});

test("deadline is enforced by the server with the browser closed; answers after it are refused", async () => {
  const a = states[6].attemptId;
  await st[6].ex({ action: "sync", attemptId: a, answers: [{ pos: 1, v: 1, f: false, seq: 1000 }] });
  await sql`update attempts set deadline = clock_timestamp() - interval '1 second', started_at = now() - interval '30 minutes' where id = ${a}`;
  const r = await st[6].ex({ action: "sync", attemptId: a, answers: [{ pos: 1, v: 3, f: false, seq: 9e12 }] });
  assert.equal(r.j.submitted, true);
  const [x] = await sql`select a.*, (select seq from attempt_questions where attempt_id = a.id and pos = 1)::int as seq from attempts a where id = ${a}`;
  assert.equal(x.submit_kind, "auto"); assert.equal(+x.submitted_at, +x.deadline); assert.equal(x.seq, 1000);
  assert.equal((await st[6].ex({ action: "start", agree: true })).j.phase, "done");
  await sql`update attempts set submitted_at = null, submit_kind = null where id = ${a}`;
  assert.equal((await sql`select finalize_expired() as n`)[0].n, 1);
});

test("grading, ties, provisional to published, and result privacy", async () => {
  const password = process.env.ADMIN_PASSWORD;
  assert.equal((await admin.call("/api/login", { role: "admin", name: "Tester", password: "wrong" })).status, 401);
  assert.equal((await admin.call("/api/login", { role: "admin", name: "Tester", password })).status, 200);
  let o = (await admin.ad({ action: "overview" })).j;
  assert.equal(o.ranking.state, "Provisional"); assert.ok(o.rows.filter((r) => r.ungraded).every((r) => r.total === null && r.rank === null));
  assert.equal((await admin.ad({ action: "publish", on: true })).status, 409);
  const { rows } = (await admin.ad({ action: "grading" })).j;
  assert.equal(rows.length, (N - 1) * 10);
  assert.equal((await admin.ad({ action: "grade", attemptId: rows[0].attempt_id, pos: rows[0].pos, score: rows[0].marks + 0.5 })).status, 400);
  for (const s of ["", null, "abc", -1]) assert.equal((await admin.ad({ action: "grade", attemptId: rows[0].attempt_id, pos: rows[0].pos, score: s })).status, 400);
  const g = await Promise.all(rows.map((r) => admin.ad({ action: "grade", attemptId: r.attempt_id, pos: r.pos, score: 2.5, feedback: "=cmd()" })));
  assert.ok(g.every((x) => x.status === 200));
  assert.equal((await st[0].ex({ action: "result" })).j.state, "waiting");
  assert.equal((await admin.ad({ action: "publish", on: true })).status, 409);
  await windowOpen(-900, -1);
  o = (await admin.ad({ action: "overview" })).j; assert.equal(o.ranking.state, "Final");
  const by = Object.fromEntries(o.rows.map((r) => [r.studentId, r]));
  // index 20 has 20 right (1st). Indexes 0 and 21 both have 0 right: a tie.
  assert.equal(by[ids[20]].rank, 1); assert.equal(by[ids[20]].total, 65); assert.equal(by[ids[0]].rank, by[ids[21]].rank); assert.equal(by[ids[6]].rank, 22);
  assert.equal(by[ids[4]].rank, 16); // page exits have no effect: 4 right
  assert.equal((await admin.ad({ action: "review", id: by[ids[20]].id, status: "disqualified", note: "" })).status, 400);
  await admin.ad({ action: "review", id: by[ids[20]].id, status: "withheld", note: "Checking the evidence first" });
  assert.equal((await admin.ad({ action: "overview" })).j.rows.find((r) => r.studentId === ids[19]).rank, 1);
  assert.equal((await admin.ad({ action: "publish", on: true })).status, 200);
  assert.equal((await st[20].ex({ action: "result" })).j.state, "withheld");
  const mine = (await st[19].ex({ action: "result" })).j; assert.equal(mine.rank, 1); assert.equal(mine.total, 63);
  assert.ok(!JSON.stringify(mine).includes(ids[18]));
  assert.equal((await admin.ad({ action: "grade", attemptId: rows[0].attempt_id, pos: rows[0].pos, score: 1 })).status, 409);
});

test("fixing a wrong answer key re-marks everyone", async () => {
  await admin.ad({ action: "publish", on: false });
  const [q] = await sql`select q.id, q.correct, q.model_answer from questions q join attempt_questions aq on aq.question_id = q.id where q.section='mcq' group by q.id order by count(*) desc limit 1`;
  const r = await admin.ad({ action: "saveQuestion", id: q.id, correct: (q.correct + 1) % 4, model_answer: "x" }); assert.equal(r.status, 200);
  const [w] = await sql`select count(*)::int as n from attempt_questions aq join questions q on q.id = aq.question_id where q.id = ${q.id} and aq.score is distinct from (case when aq.choice = q.correct then q.marks else 0 end)`;
  assert.equal(w.n, 0);
  await sql`update questions set correct = ${q.correct}, model_answer = ${q.model_answer} where id = ${q.id}`;
});

test("extra time reopens an attempt and is audited; exports work", async () => {
  const [p] = await sql`select p.id from participants p where student_id = ${ids[6]}`;
  assert.equal((await admin.ad({ action: "giveTime", id: p.id, minutes: 5, reason: "Power cut" })).status, 200);
  assert.equal((await st[6].ex({ action: "state" })).j.phase, "active");
  assert.equal((await sql`select count(*)::int as n from audit where action = 'Attempt reopened'`)[0].n, 1);
  for (const k of ["merit", "results", "attendance", "integrity", "flagged", "activity", "questions"]) for (const f of ["xlsx", "csv"]) {
    const r = await fetch(`${BASE}/api/export?kind=${k}&format=${f}`, { headers: { Cookie: `care_a=${admin.jar.care_a}` } }); assert.equal(r.status, 200, k); assert.ok((await r.arrayBuffer()).byteLength > 50);
  }
});

test("three page exits cancel the attempt; a refresh and an open exit do not; an administrator can reopen it", async () => {
  await sql`delete from attempts`; await windowOpen(); await sql`update exam set cancel_at = 3`;
  const c = st[7], a = (await c.ex({ action: "start", agree: true })).j.attemptId;
  await sql`update attempts set started_at = now() - interval '9 minutes' where id = ${a}`;
  const now = Date.now(), ev = (type, dep, ret, id = randomUUID()) => c.ex({ action: "sync", attemptId: a, q: 2, answers: [], events: [{ id, type, source: "visibilitychange", departed: dep, returned: ret, q: 2 }] });
  await c.ex({ action: "sync", attemptId: a, answers: [{ pos: 1, v: 1, f: false, seq: 5 }] });
  assert.equal((await ev("page_exit", now - 400000, now - 390000)).j.exits, 1);
  assert.equal((await ev("page_exit", now - 300000, now - 299000)).j.exits, 2);
  await ev("focus_loss", now - 200000, now - 190000);
  const rf = randomUUID(); await ev("page_exit", now - 5000, null, rf); // unloading page: not counted yet
  let r = await ev("refresh", now - 5000, now - 2000, rf); assert.equal(r.j.exits, 2); assert.equal(r.j.submitted, false);
  r = await ev("page_exit", now - 1500, now - 500); assert.equal(r.j.submitted, true);
  let s = (await c.ex({ action: "state" })).j; assert.equal(s.phase, "done"); assert.equal(s.kind, "cancelled");
  assert.equal((await c.ex({ action: "start", agree: true })).j.phase, "done");
  const [x] = await sql`select review_status, (select count(*)::int from attempt_questions where attempt_id = a.id and seq = 5) as kept from attempts a where id = ${a}`;
  assert.equal(x.review_status, "disqualified"); assert.equal(x.kept, 1);
  const [p] = await sql`select id from participants where student_id = ${ids[7]}`;
  assert.equal((await admin.ad({ action: "giveTime", id: p.id, minutes: 20, reason: "Phone call" })).status, 200);
  s = (await c.ex({ action: "state" })).j; assert.equal(s.phase, "active"); assert.equal(s.exits, 0);
  assert.equal((await ev("page_exit", Date.now() - 300, Date.now() - 100)).j.exits, 1);
  // leaves and never comes back: counted by the timer
  for (let i = 0; i < 2; i++) await sql`insert into events (id, attempt_id, type, departed_at) values (gen_random_uuid(), ${a}, 'page_exit', now() - interval '2 minutes')`;
  await sql`select finalize_expired()`;
  assert.equal((await sql`select submit_kind from attempts where id = ${a}`)[0].submit_kind, "cancelled");
});

test("timed publishing waits for closing, marking and its time", async () => {
  const c = st[8], a = (await c.ex({ action: "start", agree: true })).j.attemptId;
  const pub = async () => { await sql`select finalize_expired()`; return !!(await sql`select published_at from exam`)[0].published_at; };
  await sql`update exam set publish_at = now() - interval '1 minute'`; assert.equal(await pub(), false); // still open
  await c.ex({ action: "submit", attemptId: a, q: 1, answers: [{ pos: 25, v: "text", f: false, seq: 9 }], events: [] });
  await windowOpen(-900, -1); await sql`update exam set publish_at = now() - interval '1 minute'`; assert.equal(await pub(), false); // unmarked answer
  await sql`update attempt_questions set score = 1 where score is null`;
  await sql`update exam set publish_at = now() + interval '1 hour'`; assert.equal(await pub(), false); // too early
  await sql`update exam set publish_at = now()`; assert.equal(await pub(), true);
  await admin.ad({ action: "publish", on: false }); assert.equal(await pub(), false);
});
