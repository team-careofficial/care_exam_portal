import { cookies, headers } from "next/headers";
import { createHash, randomBytes, scryptSync, timingSafeEqual, randomInt } from "node:crypto";
import { sql } from "./db";

export const COOKIE = { student: "care_s", admin: "care_a" } as const;
type Role = keyof typeof COOKIE;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export const fail = (status: number, message: string): never => { throw new ApiError(status, message); };

export function hashCode(code: string) {
  const salt = randomBytes(12).toString("hex");
  return `${salt}:${scryptSync(cleanCode(code), salt, 32).toString("hex")}`;
}
export function checkCode(code: string, stored: string) {
  const [salt, h] = stored.split(":");
  const a = scryptSync(code, salt, 32), b = Buffer.from(h ?? "", "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}
/** Unique ID = Student ID + 4 secret characters, e.g. 26XX001-K7PQ. */
export function newCode(studentId: string) {
  const abc = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return studentId + "-" + Array.from({ length: 4 }, () => abc[randomInt(abc.length)]).join("");
}
/** Spaces, dashes and small letters do not matter when a student types it. */
export const cleanCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, "");
export const samePassword = (a: string, b: string) =>
  timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

export async function openSession(role: Role, participantId: number | null, actor: string, hours: number) {
  const token = randomBytes(32).toString("base64url");
  await sql`insert into sessions (token_hash, role, participant_id, actor, expires_at)
    values (${sha(token)}, ${role}, ${participantId}, ${actor}, now() + make_interval(hours => ${hours}))`;
  (await cookies()).set(COOKIE[role], token, {
    httpOnly: true, secure: process.env.NODE_ENV === "production",
    sameSite: "lax", path: "/", maxAge: hours * 3600,
  });
}
export async function closeSession(role: Role) {
  const jar = await cookies(), t = jar.get(COOKIE[role])?.value;
  if (t) await sql`delete from sessions where token_hash = ${sha(t)}`;
  jar.delete(COOKIE[role]);
}
export async function getSession(role: Role) {
  const t = (await cookies()).get(COOKIE[role])?.value;
  if (!t) return null;
  const [s] = await sql<{ participant_id: number | null; actor: string }[]>`
    select participant_id, actor from sessions where token_hash = ${sha(t)} and role = ${role} and expires_at > now()`;
  return s ?? null;
}
export async function requireAdmin() {
  return (await getSession("admin")) ?? fail(401, "Please sign in again.");
}
export async function requireStudent() {
  const s = await getSession("student");
  if (!s?.participant_id) fail(401, "Your session has ended, or your ID was used to sign in on another device.");
  return s!.participant_id!;
}

/** Counts failed tries. Throws 429 once the limit is reached. */
export async function throttle(key: string, max: number, minutes: number) {
  const [r] = await sql`select count(*)::int as n from throttle where key = ${key} and at > now() - make_interval(mins => ${minutes})`;
  if (r.n >= max) fail(429, `Too many attempts. Please wait ${minutes} minutes.`);
}
export const recordFail = (key: string) => sql`insert into throttle (key) values (${key})`;
export async function clientIp() {
  const h = await headers();
  return (h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0] ?? "local").trim().slice(0, 64);
}

/** Wraps a JSON POST handler: same-origin check, size limit, and safe error messages. */
export function post(fn: (body: any) => Promise<unknown>) {
  return async (req: Request) => {
    try {
      const origin = req.headers.get("origin");
      const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
      if (!origin || new URL(origin).host !== host) fail(403, "Request blocked.");
      const raw = await req.text();
      if (raw.length > 400_000) fail(413, "Request too large.");
      let body: any = {};
      try { body = raw ? JSON.parse(raw) : {}; } catch { fail(400, "Invalid request."); }
      if (!body || typeof body !== "object") fail(400, "Invalid request.");
      return Response.json((await fn(body)) ?? { ok: true });
    } catch (e) { return errorResponse(e); }
  };
}
export function errorResponse(e: unknown) {
  if (e instanceof ApiError) return Response.json({ error: e.message }, { status: e.status });
  console.error(e);
  return Response.json({ error: "Something went wrong on the server. Please try again." }, { status: 500 });
}
