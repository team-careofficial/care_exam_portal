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
  const id = String(b.studentId ?? "").trim().toUpperCase().slice(0, 40);
  if (!id || !b.code) fail(400, "Enter your Student ID and access code.");
  // Per student, so a shared Wi-Fi address cannot lock out a whole room.
  await throttle("s:" + id, 10, 10);
  await throttle("ip:" + ip, 120, 10);
  const [p] = await sql`select id, code_hash from participants where student_id = ${id}`;
  if (!checkCode(cleanCode(String(b.code)), p?.code_hash ?? DUMMY) || !p) {
    await recordFail("s:" + id); await recordFail("ip:" + ip);
    fail(401, "Student ID or access code is wrong.");
  }
  // One active session per student: the newest sign-in wins and the older device is signed out.
  const old = await sql`delete from sessions where participant_id = ${p.id} and expires_at > now() returning 1 as x`;
  if (old.length) await logDuplicate(p.id);
  await openSession("student", p.id, id, 14);
  return { ok: true };
});
