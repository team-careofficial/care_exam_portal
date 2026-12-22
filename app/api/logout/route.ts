import { closeSession, post } from "@/lib/auth";
export const POST = post(async (b) => { await closeSession(b.role === "admin" ? "admin" : "student"); });
