import ExcelJS from "exceljs";
import { errorResponse, fail, requireAdmin } from "@/lib/auth";
import { sql } from "@/lib/db";
import { getExam } from "@/lib/exam";
import { allRows, questionStats, reviewLabel } from "@/lib/results";

const time = (t: number | Date | null) => (t ? new Date(t).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", hour12: false }) : "");
const sec = (ms: number | null) => (ms == null ? "" : Math.round(ms / 1000));
const safe = (v: unknown) => (typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? "'" + v : v ?? ""); // stops spreadsheet formula injection

export async function GET(req: Request) {
  try {
    await requireAdmin();
    const u = new URL(req.url), kind = u.searchParams.get("kind") ?? "", csv = u.searchParams.get("format") === "csv";
    const rows = await allRows();
    let head: string[] = [], body: unknown[][] = [];
    if (kind === "results" || kind === "merit") {
      const list = kind === "merit" ? rows.filter((r) => r.rank).sort((a, b) => a.rank! - b.rank! || a.studentId.localeCompare(b.studentId)) : rows;
      head = ["Rank", "Student ID", "Name", "MCQ", "Short answer", "Problem solving", "Total", "Percentage", "Minutes used", "Page exits", "Review status", "Exam status"];
      body = list.map((r) => [r.rank, r.studentId, r.name, r.mcq, r.short, r.problem, r.total ?? (r.attemptId ? "Pending" : ""), r.total == null ? "" : Math.round((r.total / r.max!) * 1000) / 10,
        r.submittedAt ? Math.round((r.submittedAt - r.startedAt!) / 6000) / 10 : "", r.exits, reviewLabel(r), r.status]);
    } else if (kind === "attendance") {
      head = ["Student ID", "Name", "Email", "Present", "Started", "Submitted", "Exam status"];
      body = rows.map((r) => [r.studentId, r.name, r.email, r.attemptId ? "Yes" : "No", time(r.startedAt), time(r.submittedAt), r.status]);
    } else if (kind === "integrity" || kind === "flagged") {
      head = ["Student ID", "Name", "Page exits", "Total away (s)", "Longest away (s)", "Focus losses", "Refreshes", "Connection interruptions", "Copy/paste attempts", "Duplicate sign-ins", "Fullscreen exits", "Review status", "Note", "Reviewed by"];
      body = rows.filter((r) => r.attemptId && (kind === "integrity" || r.flagged)).map((r) => [r.studentId, r.name, r.exits, sec(r.awayMs), sec(r.longestMs), r.focusLosses, r.refreshes, r.interruptions, r.clipboard, r.duplicates, r.fullscreenExits, reviewLabel(r), r.reviewNote, r.reviewedBy]);
    } else if (kind === "activity") {
      head = ["Student ID", "Name", "Event", "Left", "Returned", "Duration (s)", "Confirmed or estimated", "Question", "Time remaining (s)", "Detected by"];
      const ev = await sql`select e.*, p.student_id, p.name from events e join attempts a on a.id = e.attempt_id join participants p on p.id = a.participant_id where not p.is_test order by p.student_id, e.departed_at`;
      body = ev.map((e) => [e.student_id, e.name, e.type, time(e.departed_at), time(e.returned_at), sec(e.duration_ms), e.estimated ? "Estimated" : "Confirmed", e.question, e.remaining_s, e.source]);
    } else if (kind === "questions") {
      head = ["Slot", "Variant", "Section", "Topic", "Difficulty", "Marks", "Times marked", "Average mark", "Average %", "Full marks", "Question"];
      body = (await questionStats()).map((q) => [q.slot, q.variant, q.section, q.topic, q.difficulty, q.marks, q.n, q.avg == null ? "" : Math.round(q.avg * 100) / 100, q.avg == null ? "" : Math.round((q.avg / q.marks) * 100), q.full_marks, q.prompt]);
    } else fail(400, "Unknown report.");

    const name = `care-exam-${kind}`;
    const e = await getExam();
    if (csv) {
      const cell = (v: unknown) => { const s = String(safe(v)); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
      return new Response("\uFEFF" + [head, ...body].map((r) => r.map(cell).join(",")).join("\r\n"), {
        headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.csv"`, "Cache-Control": "no-store" } });
    }
    const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet(kind);
    ws.addRow([`${e.title} — ${kind}`]).font = { bold: true, size: 14 };
    ws.addRow([`Team C.A.R.E · Organized by ${e.organizer} · ${time(Date.now())} (Dhaka)`]).font = { color: { argb: "FF666666" } };
    ws.addRow([]);
    const h = ws.addRow(head);
    h.eachCell((c) => { c.font = { bold: true, color: { argb: "FFFFFFFF" } }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF150A5C" } }; });
    for (const r of body) ws.addRow(r.map(safe));
    head.forEach((t, i) => { ws.getColumn(i + 1).width = Math.min(60, Math.max(t.length, ...body.map((r) => String(r[i] ?? "").length)) + 3); });
    ws.views = [{ state: "frozen", ySplit: 4 }];
    return new Response((await wb.xlsx.writeBuffer()) as ArrayBuffer, {
      headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${name}.xlsx"`, "Cache-Control": "no-store" } });
  } catch (e) { return errorResponse(e); }
}
