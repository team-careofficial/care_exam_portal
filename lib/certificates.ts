import { createDecipheriv, createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fail } from "./auth";
import { sql } from "./db";

export const KINDS = ["course", "olympiad"] as const;
export type Kind = (typeof KINDS)[number];

/** Which certificates this student can download. They open once the student has submitted. */
async function allowed(participantId: number) {
  const [r] = await sql`select p.student_id, c.key, c.course, c.olympiad from participants p
    join attempts a on a.participant_id = p.id and a.submitted_at is not null and a.review_status not in ('withheld', 'disqualified')
    cross join certificate_settings c where p.id = ${participantId}`;
  return r ? { studentId: r.student_id as string, key: r.key as string, kinds: KINDS.filter((k) => r[k]) } : null;
}
export async function listCertificates(participantId: number) {
  return { kinds: (await allowed(participantId))?.kinds ?? [] };
}
export async function openCertificate(participantId: number, kind: string, type: string) {
  const a = await allowed(participantId);
  if (!a || !a.kinds.includes(kind as Kind) || (type !== "pdf" && type !== "png")) fail(404, "This certificate is not available.");
  const key = Buffer.from(a!.key, "hex"), name = `${a!.studentId}-${kind}.${type}`;
  const f = await readFile(path.join(process.cwd(), "certs", createHmac("sha256", key).update(name).digest("hex").slice(0, 40) + ".bin"));
  const d = createDecipheriv("aes-256-gcm", key, f.subarray(0, 12));
  d.setAuthTag(f.subarray(12, 28));
  return { name, data: Buffer.concat([d.update(f.subarray(28)), d.final()]) };
}
