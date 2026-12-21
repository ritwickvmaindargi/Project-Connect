import type { Db } from "../db/index.js";

export async function audit(db: Db, actorId: string | null, action: string, targetType: string, targetId: string, before?: unknown, after?: unknown) {
  await db`INSERT INTO audit_log (actor_id, action, target_type, target_id, before, after)
           VALUES (${actorId}, ${action}, ${targetType}, ${targetId}, ${before == null ? null : db.json(before as any)}, ${after == null ? null : db.json(after as any)})`;
}
