import { post } from "@/lib/auth";
import { sql } from "@/lib/db";
// Names only, for the sign-in list. Student IDs and emails are not sent.
export const POST = post(async (b) => ({ names: await sql`select id, name from participants where is_test = ${b.test === true} order by name`,
  over: b.test !== true && (await sql`select winners is not null as w from exam`)[0].w as boolean }));
