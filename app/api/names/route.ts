import { post } from "@/lib/auth";
import { sql } from "@/lib/db";
// Names only, for the sign-in list. Student IDs and emails are not sent.
export const POST = post(async (b) => ({ names: await sql`select id, name from participants where is_test = ${b.test === true} order by name` }));
