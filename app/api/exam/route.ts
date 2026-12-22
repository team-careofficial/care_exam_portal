import { fail, post, requireStudent } from "@/lib/auth";
import { listCertificates } from "@/lib/certificates";
import { loadStudent, startAttempt, submit, sync } from "@/lib/exam";
import { studentResult } from "@/lib/student-result";

export const POST = post(async (b) => {
  const id = await requireStudent();
  switch (b.action) {
    case "state": return loadStudent(id);
    case "start":
      if (b.agree !== true) fail(400, "Please accept the rules first.");
      await startAttempt(id);
      return loadStudent(id);
    case "sync": return sync(id, b);
    case "submit":
      if (Array.isArray(b.answers) || Array.isArray(b.events)) { const r = await sync(id, b); if (r.submitted) return { ok: true }; }
      return submit(id);
    case "certificates": return listCertificates(id);
    case "result": return studentResult(id);
    default: return fail(400, "Unknown action.");
  }
});
