import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { NOTIFICATION_TYPES, NotificationPrefSchema } from "@connect/shared";
import { requireUser } from "../lib/auth.js";
import { defaultPref } from "../lib/notify.js";
import { doc, params, parse } from "../lib/validate.js";

const tags = ["notifications"];

export default async function notificationRoutes(app: FastifyInstance) {
  const db = app.db;

  app.get("/notifications", { schema: doc({ tags, summary: "My notifications, newest first" }) }, async (req) => {
    const u = requireUser(req);
    const q = parse(z.object({ before: z.string().datetime({ offset: true }).optional(), unreadOnly: z.enum(["true", "false"]).optional() }), req.query);
    const rows = await db`SELECT id, type, payload, read_at, created_at FROM notifications WHERE user_id = ${u.id}
      ${q.before ? db`AND created_at < ${q.before}` : db``} ${q.unreadOnly === "true" ? db`AND read_at IS NULL` : db``}
      ORDER BY created_at DESC LIMIT 50`;
    return rows.map((n) => ({ id: n.id, type: n.type, text: n.payload.text, link: n.payload.link ?? null, payload: n.payload, readAt: n.read_at, createdAt: n.created_at }));
  });
  app.post("/notifications/:id/read", { schema: doc({ tags, summary: "Mark one as read" }) }, async (req) => {
    const u = requireUser(req);
    await db`UPDATE notifications SET read_at = coalesce(read_at, now()) WHERE id = ${params(req.params)} AND user_id = ${u.id}`;
    return { ok: true };
  });
  app.post("/notifications/read-all", { schema: doc({ tags, summary: "Mark all as read" }) }, async (req) => {
    const u = requireUser(req);
    await db`UPDATE notifications SET read_at = now() WHERE user_id = ${u.id} AND read_at IS NULL`;
    return { ok: true };
  });

  // NOT-01: per-event channel preferences.
  app.get("/me/notification-prefs", { schema: doc({ tags, summary: "Per-event preferences for in-app, email and push" }) }, async (req) => {
    const u = requireUser(req);
    const rows = await db`SELECT type, in_app, email, push FROM notification_prefs WHERE user_id = ${u.id}`;
    return NOTIFICATION_TYPES.map((type) => {
      const r = rows.find((x) => x.type === type);
      const d = defaultPref(type);
      return { type, inApp: r?.in_app ?? d.inApp, email: r?.email ?? d.email, push: r?.push ?? d.push };
    });
  });
  app.put("/me/notification-prefs", { schema: doc({ tags, summary: "Update preferences", body: NotificationPrefSchema }) }, async (req) => {
    const u = requireUser(req);
    const b = parse(NotificationPrefSchema, req.body);
    await db.begin(async (tx) => {
      for (const p of b.prefs) {
        await tx`INSERT INTO notification_prefs (user_id, type, in_app, email, push) VALUES (${u.id}, ${p.type}, ${p.inApp}, ${p.email}, ${p.push})
                 ON CONFLICT (user_id, type) DO UPDATE SET in_app = EXCLUDED.in_app, email = EXCLUDED.email, push = EXCLUDED.push`;
      }
    });
    return { ok: true };
  });
}
