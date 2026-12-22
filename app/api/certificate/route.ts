import { errorResponse, requireStudent } from "@/lib/auth";
import { openCertificate } from "@/lib/certificates";

export async function GET(req: Request) {
  try {
    const id = await requireStudent(), q = new URL(req.url).searchParams, type = q.get("type") ?? "";
    const c = await openCertificate(id, q.get("kind") ?? "", type);
    return new Response(new Uint8Array(c.data), { headers: {
      "Content-Type": type === "pdf" ? "application/pdf" : "image/png",
      "Content-Disposition": `${q.has("view") ? "inline" : "attachment"}; filename="${c.name}"`,
      "Cache-Control": "private, no-store",
    } });
  } catch (e) { return errorResponse(e); }
}
