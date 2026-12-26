import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  LIMITS, RECOMMENDATION_RELATIONSHIP_LABELS, RecommendationDisplaySchema, RecommendationEditSchema,
  RecommendationRequestSchema, RecommendationSchema,
} from "@connect/shared";
import type { Db } from "../db/index.js";
import { requireUser, requireVerified } from "../lib/auth.js";
import { HttpError, badRequest, conflict, forbidden, notFound } from "../lib/errors.js";
import { notify } from "../lib/notify.js";
import { assertCleanText } from "../lib/posts.js";
import { doc, parse } from "../lib/validate.js";

/**
 * Recommendations between colleagues (17 Dec 2026, Ritwick).
 *
 * - Only people who share work history can ask for or write one. "Share work history" means both have a
 *   verified employment entry at the same company and the dates overlap (guess RC1).
 * - Anyone can ask a colleague for one, or write one without being asked.
 * - The person who receives it decides whether to highlight it on their profile (at most 4) and can hide it.
 */

/** Last day of an entry for overlap checks: today while it is still current. */
const entryEnd = (db: Db, a: "ea" | "eb") => db`CASE WHEN ${db(a)}.is_current AND ${db(a)}.exit_status NOT IN ('verified','not_verified') THEN current_date
  ELSE coalesce(${db(a)}.exit_end_date, ${db(a)}.end_date, current_date) END`;

/** Companies where two people worked at the same time with verified entries, most recent first. */
export async function sharedCompanies(db: Db, a: string, b: string) {
  if (a === b) return [];
  return db<{ id: string; name: string }[]>`
    SELECT c.id, c.name FROM employment_entries ea
    JOIN employment_entries eb ON eb.company_id = ea.company_id AND eb.user_id = ${b} AND eb.status = 'verified'
    JOIN companies c ON c.id = ea.company_id
    WHERE ea.user_id = ${a} AND ea.status = 'verified'
      AND ea.start_date <= ${entryEnd(db, "eb")} AND eb.start_date <= ${entryEnd(db, "ea")}
    GROUP BY c.id, c.name ORDER BY max(least(${entryEnd(db, "ea")}, ${entryEnd(db, "eb")})) DESC, c.name`;
}

async function blockedEitherWay(db: Db, a: string, b: string) {
  const [r] = await db`SELECT 1 FROM blocks WHERE kind = 'block' AND blocked_type = 'user'
    AND ((blocker_user_id = ${a} AND blocked_id = ${b}) OR (blocker_user_id = ${b} AND blocked_id = ${a}))`;
  return !!r;
}

/** Number of recommendations shown on a person's profile, and the highlighted ones (at most 4). */
export async function profileRecommendations(db: Db, userId: string) {
  const [c] = await db<{ n: number }[]>`SELECT count(*)::int AS n FROM recommendations r JOIN users au ON au.id = r.author_id
    WHERE r.recipient_id = ${userId} AND NOT r.hidden AND au.status = 'active' AND au.platform_role = 'user'`;
  const highlighted = await listFor(db, userId, { highlightedOnly: true });
  return { count: c.n, highlighted };
}

async function listFor(db: Db, recipientId: string, opts: { highlightedOnly?: boolean; includeHidden?: boolean } = {}) {
  const rows = await db`
    SELECT r.*, ap.name AS author_name, ap.headline AS author_headline, ap.avatar_url AS author_avatar, c.name AS company_name
    FROM recommendations r JOIN users au ON au.id = r.author_id JOIN employee_profiles ap ON ap.user_id = r.author_id
    JOIN companies c ON c.id = r.company_id
    WHERE r.recipient_id = ${recipientId} AND au.status = 'active' AND au.platform_role = 'user'
      ${opts.includeHidden ? db`` : db`AND NOT r.hidden`} ${opts.highlightedOnly ? db`AND r.highlighted` : db``}
    ORDER BY r.highlighted DESC, r.highlighted_at ASC NULLS LAST, r.created_at DESC LIMIT 200`;
  return rows.map(view);
}

function view(r: any) {
  return {
    id: r.id,
    author: r.author_name !== undefined ? { id: r.author_id, name: r.author_name, headline: r.author_headline, avatarUrl: r.author_avatar } : { id: r.author_id },
    recipient: r.recipient_name !== undefined ? { id: r.recipient_id, name: r.recipient_name, headline: r.recipient_headline, avatarUrl: r.recipient_avatar } : { id: r.recipient_id },
    company: { id: r.company_id, name: r.company_name },
    relationship: r.relationship,
    relationshipText: RECOMMENDATION_RELATIONSHIP_LABELS[r.relationship as keyof typeof RECOMMENDATION_RELATIONSHIP_LABELS],
    body: r.body,
    highlighted: r.highlighted,
    hidden: r.hidden,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export default async function recommendationRoutes(app: FastifyInstance) {
  const db = app.db;
  const tags = ["recommendations"];
  const IdParams = z.object({ id: z.string().uuid() });

  async function personName(id: string) {
    const [p] = await db`SELECT p.name FROM employee_profiles p JOIN users u ON u.id = p.user_id
      WHERE p.user_id = ${id} AND u.status = 'active' AND u.platform_role = 'user'`;
    if (!p) throw notFound("Person");
    return p.name as string;
  }

  /** Checks the pair may exchange recommendations and returns the company to file it under. */
  async function workedTogether(me: string, other: string, companyId?: string) {
    if (me === other) throw badRequest("You cannot recommend yourself");
    const name = await personName(other);
    if (await blockedEitherWay(db, me, other)) throw forbidden("You can't exchange recommendations with this person");
    const shared = await sharedCompanies(db, me, other);
    if (!shared.length) {
      throw new HttpError(403, "no_shared_work_history",
        `You can only exchange recommendations with people you have worked with. You and ${name} need verified jobs at the same company at the same time.`);
    }
    const company = companyId ? shared.find((c) => c.id === companyId) : shared[0];
    if (!company) throw badRequest("You did not work together at that company", [{ field: "companyId", message: "Pick a company where you both worked at the same time" }]);
    return { name, company, shared };
  }

  // People I can ask or recommend: everyone who shares verified work history with me.
  app.get("/me/recommendation-colleagues", { schema: doc({ tags, summary: "People who share verified work history with me, for recommendations" }) }, async (req) => {
    const u = requireUser(req);
    const { q } = parse(z.object({ q: z.string().trim().max(100).default("") }), req.query);
    const rows = await db`
      SELECT eb.user_id AS id, ep.name, ep.headline, ep.avatar_url AS "avatarUrl",
        json_agg(DISTINCT jsonb_build_object('id', c.id, 'name', c.name)) AS companies,
        EXISTS (SELECT 1 FROM recommendations r WHERE r.author_id = ${u.id} AND r.recipient_id = eb.user_id) AS "iRecommended",
        EXISTS (SELECT 1 FROM recommendations r WHERE r.author_id = eb.user_id AND r.recipient_id = ${u.id}) AS "theyRecommended",
        EXISTS (SELECT 1 FROM recommendation_requests rq WHERE rq.requester_id = ${u.id} AND rq.recommender_id = eb.user_id AND rq.status = 'pending') AS "iAsked",
        EXISTS (SELECT 1 FROM recommendation_requests rq WHERE rq.requester_id = eb.user_id AND rq.recommender_id = ${u.id} AND rq.status = 'pending') AS "theyAsked"
      FROM employment_entries ea
      JOIN employment_entries eb ON eb.company_id = ea.company_id AND eb.user_id <> ea.user_id AND eb.status = 'verified'
      JOIN companies c ON c.id = ea.company_id
      JOIN users bu ON bu.id = eb.user_id AND bu.status = 'active' AND bu.platform_role = 'user'
      JOIN employee_profiles ep ON ep.user_id = eb.user_id
      WHERE ea.user_id = ${u.id} AND ea.status = 'verified'
        AND ea.start_date <= ${entryEnd(db, "eb")} AND eb.start_date <= ${entryEnd(db, "ea")}
        ${q ? db`AND ep.name ILIKE ${"%" + q.replace(/[%_\\]/g, "") + "%"}` : db``}
        AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.kind = 'block' AND b.blocked_type = 'user'
          AND ((b.blocker_user_id = ${u.id} AND b.blocked_id = eb.user_id) OR (b.blocker_user_id = eb.user_id AND b.blocked_id = ${u.id})))
      GROUP BY eb.user_id, ep.name, ep.headline, ep.avatar_url ORDER BY ep.name LIMIT 100`;
    return rows;
  });

  // Everything about my recommendations, for the Recommendations page.
  app.get("/me/recommendations", { schema: doc({ tags, summary: "Recommendations I received and gave, and requests to and from me" }) }, async (req) => {
    const u = requireUser(req);
    const received = await listFor(db, u.id, { includeHidden: true });
    const given = (await db`
      SELECT r.*, rp.name AS recipient_name, rp.headline AS recipient_headline, rp.avatar_url AS recipient_avatar, c.name AS company_name
      FROM recommendations r JOIN employee_profiles rp ON rp.user_id = r.recipient_id JOIN users ru ON ru.id = r.recipient_id AND ru.status = 'active' AND ru.platform_role = 'user'
      JOIN companies c ON c.id = r.company_id WHERE r.author_id = ${u.id} ORDER BY r.created_at DESC LIMIT 200`).map(view);
    const requestsToMe = await db`
      SELECT rq.id, rq.message, rq.created_at AS "createdAt", c.id AS "companyId", c.name AS "companyName",
        p.user_id AS "userId", p.name, p.headline, p.avatar_url AS "avatarUrl"
      FROM recommendation_requests rq JOIN employee_profiles p ON p.user_id = rq.requester_id JOIN users ru ON ru.id = rq.requester_id AND ru.status = 'active' AND ru.platform_role = 'user'
      JOIN companies c ON c.id = rq.company_id WHERE rq.recommender_id = ${u.id} AND rq.status = 'pending' ORDER BY rq.created_at DESC`;
    const myRequests = await db`
      SELECT rq.id, rq.message, rq.status, rq.created_at AS "createdAt", c.name AS "companyName",
        p.user_id AS "userId", p.name, p.headline, p.avatar_url AS "avatarUrl"
      FROM recommendation_requests rq JOIN employee_profiles p ON p.user_id = rq.recommender_id JOIN users ru ON ru.id = rq.recommender_id AND ru.platform_role = 'user'
      JOIN companies c ON c.id = rq.company_id WHERE rq.requester_id = ${u.id} AND rq.status IN ('pending','declined')
      ORDER BY rq.created_at DESC LIMIT 100`;
    return { received, given, requestsToMe, myRequests, maxHighlighted: LIMITS.highlightedRecommendations };
  });

  // A person's recommendations as anyone sees them (hidden ones left out), highlighted first.
  app.get("/users/:id/recommendations", { schema: doc({ tags, summary: "A person's recommendations, highlighted first", auth: false }) }, async (req) => {
    const { id } = parse(IdParams, req.params);
    await personName(id);
    return listFor(db, id);
  });

  // Ask a colleague for a recommendation.
  app.post("/recommendations/requests", { schema: doc({ tags, summary: "Ask a colleague for a recommendation", body: RecommendationRequestSchema }), config: { rateLimit: { max: 30, timeWindow: "1 hour" } } }, async (req, reply) => {
    const u = requireVerified(req);
    const b = parse(RecommendationRequestSchema, req.body);
    const { company } = await workedTogether(u.id, b.userId, b.companyId);
    await assertCleanText(db, u.id, [{ field: "message", text: b.message }], "comment");
    const [already] = await db`SELECT 1 FROM recommendations WHERE author_id = ${b.userId} AND recipient_id = ${u.id}`;
    if (already) throw conflict("This person has already written you a recommendation");
    const [open] = await db`SELECT 1 FROM recommendation_requests WHERE requester_id = ${u.id} AND recommender_id = ${b.userId} AND status = 'pending'`;
    if (open) throw conflict("You have already asked this person. Wait for their reply, or withdraw the request first.");
    const [r] = await db`INSERT INTO recommendation_requests (requester_id, recommender_id, company_id, message)
      VALUES (${u.id}, ${b.userId}, ${company.id}, ${b.message || null}) RETURNING id`;
    const [me] = await db`SELECT name FROM employee_profiles WHERE user_id = ${u.id}`;
    await notify(db, [b.userId], "recommendation_requested", { text: `${me.name} asked you for a recommendation for their time at ${company.name}.`, link: "/recommendations" });
    reply.code(201);
    return { id: r.id };
  });

  app.post("/recommendations/requests/:id/decline", { schema: doc({ tags, summary: "Decline a request for a recommendation (the asker is not notified)" }) }, async (req) => {
    const u = requireUser(req);
    const { id } = parse(IdParams, req.params);
    const r = await db`UPDATE recommendation_requests SET status = 'declined', decided_at = now()
      WHERE id = ${id} AND recommender_id = ${u.id} AND status = 'pending'`;
    if (!r.count) throw notFound("Request");
    return { ok: true };
  });

  app.delete("/recommendations/requests/:id", { schema: doc({ tags, summary: "Withdraw my request for a recommendation" }) }, async (req) => {
    const u = requireUser(req);
    const { id } = parse(IdParams, req.params);
    const r = await db`UPDATE recommendation_requests SET status = 'withdrawn', decided_at = now()
      WHERE id = ${id} AND requester_id = ${u.id} AND status IN ('pending','declined')`;
    if (!r.count) throw notFound("Request");
    return { ok: true };
  });

  // Write a recommendation, asked for or not.
  app.post("/recommendations", { schema: doc({ tags, summary: "Write a recommendation for a colleague", body: RecommendationSchema }), config: { rateLimit: { max: 30, timeWindow: "1 hour" } } }, async (req, reply) => {
    const u = requireVerified(req);
    const b = parse(RecommendationSchema, req.body);
    let companyId = b.companyId;
    if (b.requestId) {
      const [rq] = await db`SELECT * FROM recommendation_requests WHERE id = ${b.requestId} AND recommender_id = ${u.id} AND requester_id = ${b.recipientId}`;
      if (!rq) throw notFound("Request");
      companyId ??= rq.company_id;
    }
    const { name, company } = await workedTogether(u.id, b.recipientId, companyId);
    await assertCleanText(db, u.id, [{ field: "body", text: b.body }], "comment");
    const [exists] = await db`SELECT 1 FROM recommendations WHERE author_id = ${u.id} AND recipient_id = ${b.recipientId}`;
    if (exists) throw conflict(`You have already recommended ${name}. You can edit that recommendation instead.`);
    const rec = await db.begin(async (tx) => {
      const [r] = await tx`INSERT INTO recommendations (author_id, recipient_id, company_id, relationship, body, request_id)
        VALUES (${u.id}, ${b.recipientId}, ${company.id}, ${b.relationship}, ${b.body}, ${b.requestId ?? null}) RETURNING id`;
      // Any open request from this person to me is answered by this recommendation.
      await tx`UPDATE recommendation_requests SET status = 'written', decided_at = now()
        WHERE requester_id = ${b.recipientId} AND recommender_id = ${u.id} AND status IN ('pending','declined')`;
      return r;
    });
    const [me] = await db`SELECT name FROM employee_profiles WHERE user_id = ${u.id}`;
    await notify(db, [b.recipientId], "recommendation_received", {
      text: `${me.name} wrote you a recommendation. You can highlight it on your profile.`, link: "/recommendations",
    });
    reply.code(201);
    return { id: rec.id };
  });

  // The writer can edit or delete their own recommendation at any time.
  app.patch("/recommendations/:id", { schema: doc({ tags, summary: "Edit a recommendation I wrote", body: RecommendationEditSchema }) }, async (req) => {
    const u = requireUser(req);
    const { id } = parse(IdParams, req.params);
    const b = parse(RecommendationEditSchema, req.body);
    await assertCleanText(db, u.id, [{ field: "body", text: b.body }], "comment");
    const fields: Record<string, unknown> = {};
    if (b.body !== undefined) fields.body = b.body;
    if (b.relationship !== undefined) fields.relationship = b.relationship;
    if (!Object.keys(fields).length) return { ok: true };
    const r = await db`UPDATE recommendations SET ${db(fields as any)}, updated_at = now() WHERE id = ${id} AND author_id = ${u.id}`;
    if (!r.count) throw notFound("Recommendation");
    return { ok: true };
  });

  app.delete("/recommendations/:id", { schema: doc({ tags, summary: "Delete a recommendation I wrote" }) }, async (req) => {
    const u = requireUser(req);
    const { id } = parse(IdParams, req.params);
    const r = await db`DELETE FROM recommendations WHERE id = ${id} AND author_id = ${u.id}`;
    if (!r.count) throw notFound("Recommendation");
    return { ok: true };
  });

  // The person who received it: highlight on the profile (max 4), or hide it from the profile altogether.
  app.put("/recommendations/:id/display", { schema: doc({ tags, summary: "Highlight or hide a recommendation I received (at most 4 highlighted)", body: RecommendationDisplaySchema }) }, async (req) => {
    const u = requireUser(req);
    const { id } = parse(IdParams, req.params);
    const b = parse(RecommendationDisplaySchema, req.body);
    return db.begin(async (tx) => {
      // Lock my recommendations so two quick clicks cannot go past the limit.
      const mine = await tx`SELECT id, highlighted, hidden FROM recommendations WHERE recipient_id = ${u.id} FOR UPDATE`;
      const rec = mine.find((r) => r.id === id);
      if (!rec) throw notFound("Recommendation");
      let highlighted = b.highlighted ?? rec.highlighted;
      const hidden = b.hidden ?? rec.hidden;
      if (hidden) highlighted = false; // a hidden one cannot be highlighted
      if (highlighted && !rec.highlighted) {
        const n = mine.filter((r) => r.highlighted && r.id !== id).length;
        if (n >= LIMITS.highlightedRecommendations) {
          throw conflict(`You can highlight up to ${LIMITS.highlightedRecommendations} recommendations. Remove one from your highlights first.`);
        }
      }
      await tx`UPDATE recommendations SET highlighted = ${highlighted}, hidden = ${hidden},
        highlighted_at = ${highlighted ? (rec.highlighted ? tx`highlighted_at` : tx`now()`) : null} WHERE id = ${id}`;
      return { ok: true, highlighted, hidden };
    });
  });
}
