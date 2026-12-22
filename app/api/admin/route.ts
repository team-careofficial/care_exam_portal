import { fail, post, requireAdmin } from "@/lib/auth";
import { actions } from "@/lib/admin";
export const POST = post(async (b) => {
  const a = await requireAdmin();
  const fn = Object.hasOwn(actions, String(b.action)) ? actions[b.action] : null;
  return fn ? fn(b, a.actor) : fail(400, "Unknown action.");
});
