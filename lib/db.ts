import postgres from "postgres";
type G = typeof globalThis & { __sql?: postgres.Sql };
const g = globalThis as G;
function connect() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  // prepare:false is required by the Supabase transaction pooler
  return postgres(url, { prepare: false, max: 5, idle_timeout: 20, ssl: local ? false : "require" });
}
export const sql: postgres.Sql = new Proxy(function () {} as unknown as postgres.Sql, {
  apply: (_t, _s, args) => ((g.__sql ??= connect()) as any)(...args),
  get: (_t, k) => { const c = (g.__sql ??= connect()) as any; const v = c[k]; return typeof v === "function" ? v.bind(c) : v; },
});
export type Tx = postgres.TransactionSql | postgres.Sql;
