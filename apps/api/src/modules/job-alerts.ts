import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { JobAlertSchema } from "@connect/shared";
import { requireUser } from "../lib/auth.js";
import type { Db } from "../db/index.js";
import { notFound } from "../lib/errors.js";
import { alertTarget } from "../lib/job-alerts.js";
import { defaultPref } from "../lib/notify.js";
import { doc, parse } from "../lib/validate.js";

const tags = ["jobs"];
const TokenQuery = z.object({ token: z.string().uuid() });

async function setEmail(db: Db, userId: string, email: boolean) {
  const d = defaultPref("job_alerts");
  await db`INSERT INTO notification_prefs (user_id, type, in_app, email, push) VALUES (${userId}, 'job_alerts', ${d.inApp}, ${email}, ${d.push})
           ON CONFLICT (user_id, type) DO UPDATE SET email = EXCLUDED.email`;
}

/** Job alerts by email (23 Dec, DECISIONS JA1-JA7). Sending is in lib/job-alerts.ts. */
export default async function jobAlertRoutes(app: FastifyInstance) {
  const db = app.db;

  // Mail apps' own Unsubscribe button posts a form (RFC 8058); its body carries nothing we need.
  app.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string" }, (_req, _body, done) => done(null, null));

  app.get("/me/job-alerts", { schema: doc({ tags, summary: "My job alerts: on or off, what they match, and what is missing for them to work" }) }, async (req) => {
    const u = requireUser(req);
    const [p] = await db`SELECT email FROM notification_prefs WHERE user_id = ${u.id} AND type = 'job_alerts'`;
    const t = await alertTarget(db, u.id);
    const missing = [
      ...(u.emailVerified ? [] : ["email"]), ...(u.adultConfirmed ? [] : ["age"]),
      ...(t.roles.length ? [] : ["role"]), ...(t.locations.length ? [] : ["location"]),
    ];
    return { email: p?.email ?? defaultPref("job_alerts").email, roles: t.roles, locations: t.locations.map((l) => ({ id: l.id, name: l.name })), missing };
  });

  app.put("/me/job-alerts", { schema: doc({ tags, summary: "Turn job alert emails on or off", body: JobAlertSchema }) }, async (req) => {
    const u = requireUser(req);
    await setEmail(db, u.id, parse(JobAlertSchema, req.body).email);
    return { ok: true };
  });

  // From the link in the email: no sign-in. A GET never changes anything, because mail scanners open links.
  app.post("/job-alerts/unsubscribe", { schema: doc({ tags, summary: "Stop job alert emails using the token in the email", query: TokenQuery, auth: false }) }, async (req) => {
    const { token } = parse(TokenQuery, req.query);
    const [a] = await db`SELECT user_id FROM job_alerts WHERE unsubscribe_token = ${token}`;
    if (!a) throw notFound("Job alert");
    await setEmail(db, a.user_id, false);
    return { ok: true };
  });
}
