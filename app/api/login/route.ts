import { checkCode, cleanCode, clientIp, fail, openSession, post, recordFail, samePassword, throttle } from "@/lib/auth";
import { logDuplicate } from "@/lib/exam";
import { sql } from "@/lib/db";

const DUMMY = "00".repeat(12) + ":" + "00".repeat(32);

export const POST = post(async (b) => {
  const ip = await clientIp();
  if (b.role === "admin") {
    const pw = process.env.ADMIN_PASSWORD ?? "";
    if (pw.length < 12) fail(503, "ADMIN_PASSWORD is not set, or is shorter than 12 characters.");
    await throttle("admin:" + ip, 8, 15);
    await throttle("admin", 40, 15);
    const name = String(b.name ?? "").trim().slice(0, 60);
    if (!name) fail(400, "Enter your name. It appears in the audit log.");
    if (!samePassword(String(b.password ?? ""), pw)) { await recordFail("admin:" + ip); await recordFail("admin"); fail(401, "Wrong password."); }
    await openSession("admin", null, name, 12);
    await sql`insert into audit (actor, action) values (${name}, 'Signed in')`;
    return { ok: true };
  }
  // Students pick their name from the list, so the browser sends the participant number.
  const pid = Number.isInteger(b.participant) ? (b.participant as number) : null;
  const sid = String(b.studentId ?? "").trim().toUpperCase().slice(0, 40);
  if (!pid && !sid) fail(400, "Choose your name first.");
  const code = cleanCode(String(b.code ?? "").slice(0, 60));
  if (!code) fail(400, "Type your Unique ID.");
  const [p] = pid ? await sql`select id, student_id, code_hash from participants where id = ${pid}`
    : await sql`select id, student_id, code_hash from participants where student_id = ${sid}`;
  if (p && code === cleanCode(p.student_id)) fail(400, `Almost. Your Unique ID also has 4 characters after ${p.student_id}. Type all of it.`);
  // Per student, so a shared Wi-Fi address cannot lock out a whole room.
  const key = "s:" + (p ? p.student_id : sid || pid);
  await throttle(key, 12, 5);
  await throttle("ip:" + ip, 150, 10);
  if (!checkCode(code, p?.code_hash ?? DUMMY) || !p) {
    await recordFail(key); await recordFail("ip:" + ip);
    fail(401, "This Unique ID does not match the name you chose. Check both.");
  }
  // One active session per student: the newest sign-in wins and the older device is signed out.
  const old = await sql`delete from sessions where participant_id = ${p.id} and expires_at > now() returning 1 as x`;
  if (old.length) await logDuplicate(p.id);
  await openSession("student", p.id, p.student_id, 14);
  return { ok: true };
});
