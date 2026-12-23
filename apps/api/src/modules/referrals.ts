import type { FastifyInstance } from "fastify";
import { LIMITS, ReferralAnswerSchema, ReferralAskSchema, ReferralMarkSchema } from "@connect/shared";
import type { Db } from "../db/index.js";
import { requireAdult, requireUser, requireVerified } from "../lib/auth.js";
import { memberRole } from "../lib/company.js";
import { badRequest, conflict, forbidden, notFound, tooMany, unprocessable } from "../lib/errors.js";
import { notify } from "../lib/notify.js";
import { assertCleanText } from "../lib/posts.js";
import { profileGaps } from "../lib/profile.js";
import {
  attachToApplication, canStillRefer, isVerifiedCurrent, lockReferrals, notAvailableText, possibleReferrers, referralCompanies, referralExpiry,
} from "../lib/referrals.js";
import { doc, params, parse } from "../lib/validate.js";
import { loadJob, missingCerts } from "./jobs.js";

const tags = ["referrals"];

/** What the person who asked sees: a decline and no reply look the same. */
const askerStatus = (r: any) =>
  r.status === "declined" || r.status === "expired" || (r.status === "pending" && new Date(r.expires_at) <= new Date()) ? "unavailable" : r.status;

export default async function referralRoutes(app: FastifyInstance) {
  const db = app.db;

  const nameOf = async (tx: Db, id: string) => (await tx`SELECT name FROM employee_profiles WHERE user_id = ${id}`)[0]?.name as string;

  /** Someone on the hiring team, or already employed at the company, has no use for a referral there. */
  async function isInsider(userId: string, job: any, companyIds: string[]) {
    if (!job.is_platform && (await memberRole(db, job.company_id, userId))) return true;
    if (!companyIds.length) return false;
    const [e] = await db`SELECT 1 FROM employment_entries e WHERE e.user_id = ${userId} AND e.company_id = ANY(${companyIds}::uuid[]) AND ${isVerifiedCurrent(db)}`;
    return !!e;
  }

  async function myAsks(userId: string, jobId?: string) {
    const rows = await db`
      SELECT r.*, p.name, p.headline, p.avatar_url, j.title, j.status AS job_status, c.name AS company_name, jc.is_platform,
        EXISTS (SELECT 1 FROM applications a WHERE a.referral_id = r.id) AS used
      FROM referrals r JOIN employee_profiles p ON p.user_id = r.referrer_id JOIN jobs j ON j.id = r.job_id
      JOIN companies jc ON jc.id = j.company_id JOIN companies c ON c.id = r.company_id
      WHERE r.requester_id = ${userId} AND r.status <> 'withdrawn' ${jobId ? db`AND r.job_id = ${jobId}` : db``}
      ORDER BY r.created_at DESC LIMIT 100`;
    return rows.map((r) => ({
      id: r.id, status: askerStatus(r), message: r.message, note: r.note, createdAt: r.created_at, expiresAt: r.expires_at,
      referrer: { id: r.referrer_id, name: r.name, headline: r.headline, avatarUrl: r.avatar_url },
      job: { id: r.job_id, title: r.title, status: r.job_status, listed: r.is_platform }, company: { id: r.company_id, name: r.company_name },
      markedReferredAt: r.marked_referred_at, usedInApplication: r.used,
    }));
  }

  app.get("/jobs/:id/referrals", { schema: doc({ tags, summary: "Who I can ask for a referral for this job, and my requests for it" }) }, async (req) => {
    const u = requireUser(req);
    const job = await loadJob(db, params(req.params));
    if (!job || ["draft", "deleted"].includes(job.status)) throw notFound("Job");
    const mine = await myAsks(u.id, job.id);
    const companies = await referralCompanies(db, job);
    const companyIds = companies.map((c) => c.id);
    const none = { company: companies[0] ?? null, people: [], canAsk: false, mine };
    if (job.status !== "open" || !companies.length || (await isInsider(u.id, job, companyIds))) return none;
    const asked = new Set(mine.map((m) => m.referrer.id));
    const people = (await possibleReferrers(db, u.id, companyIds)).filter((p) => !asked.has(p.id));
    const live = mine.some((m) => m.status === "pending" || m.status === "accepted");
    return { company: companies[0], people, canAsk: !live && people.length > 0, mine };
  });

  app.post("/jobs/:id/referrals", {
    schema: doc({ tags, summary: "Ask someone I follow, who works at the company, to refer me", body: ReferralAskSchema }),
    config: { rateLimit: { max: 30, timeWindow: "1 hour" } },
  }, async (req, reply) => {
    const u = requireAdult(requireVerified(req));
    const jobId = params(req.params);
    const b = parse(ReferralAskSchema, req.body);
    const job = await loadJob(db, jobId);
    if (!job || job.status !== "open" || job.company_status !== "active") throw badRequest("This job is not open for applications");
    const companyIds = (await referralCompanies(db, job)).map((c) => c.id);
    if (await isInsider(u.id, job, companyIds)) throw forbidden("You already work at this company");
    const [person] = await possibleReferrers(db, u.id, companyIds, b.referrerId);
    if (!person) throw forbidden("You can ask only people you follow whose current job at this company is verified");
    // Ask only for a job you could apply to, so the referrer's time is not wasted.
    const gaps = job.is_platform ? [] : await profileGaps(db, u.id);
    if (gaps.length) throw unprocessable("Complete your profile before asking for a referral", gaps.map((message) => ({ field: "profile", message })));
    const missing = await missingCerts(db, u.id, jobId);
    if (missing.length) throw unprocessable(`This job needs ${missing.map((c) => c.name).join(" and ")} on your profile`);
    await assertCleanText(db, u.id, [{ field: "message", text: b.message }], "comment");
    const id = await db.begin(async (tx) => {
      await lockReferrals(tx, u.id);
      // A lapsed request must not hold the place until the next expiry run.
      await tx`UPDATE referrals SET status = 'expired', answered_at = now() WHERE job_id = ${jobId} AND requester_id = ${u.id} AND status = 'pending' AND expires_at <= now()`;
      const before = await tx`SELECT status, referrer_id FROM referrals WHERE job_id = ${jobId} AND requester_id = ${u.id}`;
      if (before.some((r) => r.status === "accepted")) throw conflict("You already have a referral for this job");
      if (before.some((r) => r.status === "pending")) throw conflict("You have already asked someone about this job. Wait for their reply, or withdraw that request first.");
      if (before.some((r) => r.referrer_id === person.id && r.status !== "withdrawn")) throw conflict(`You have already asked ${person.name} about this job`);
      const [{ n }] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM referrals WHERE requester_id = ${u.id}
        AND created_at >= date_trunc('day', now() AT TIME ZONE ${LIMITS.postDayTimeZone}) AT TIME ZONE ${LIMITS.postDayTimeZone}`;
      if (n >= LIMITS.referralAsksPerDay) throw tooMany(`You can ask for up to ${LIMITS.referralAsksPerDay} referrals a day. Try again tomorrow.`);
      const [r] = await tx<{ id: string }[]>`INSERT INTO referrals (job_id, company_id, requester_id, referrer_id, message, expires_at)
        VALUES (${jobId}, ${person.companyId}, ${u.id}, ${person.id}, ${b.message || null}, now() + ${referralExpiry}::interval) RETURNING id`;
      await notify(tx, [person.id], "referral_requested", {
        text: `${await nameOf(tx, u.id)} asked you to refer them for ${job.title} at ${job.is_platform ? job.employer_name : job.company_name}.`, link: "/referrals?tab=for-me", jobId,
      });
      return r.id;
    });
    reply.code(201);
    return { id };
  });

  app.get("/me/referrals", { schema: doc({ tags, summary: "Referral requests to me, people I referred, and my own requests" }) }, async (req) => {
    const u = requireUser(req);
    const rows = await db`
      SELECT r.*, p.name, p.headline, p.avatar_url, j.title, c.name AS company_name, jc.is_platform
      FROM referrals r JOIN employee_profiles p ON p.user_id = r.requester_id JOIN users ru ON ru.id = r.requester_id AND ru.status = 'active'
      JOIN jobs j ON j.id = r.job_id JOIN companies jc ON jc.id = j.company_id JOIN companies c ON c.id = r.company_id
      WHERE r.referrer_id = ${u.id} AND (r.status = 'accepted' OR (r.status = 'pending' AND r.expires_at > now() AND j.status = 'open'))
      ORDER BY r.created_at DESC LIMIT 200`;
    // Whether the person applied, and what came of it, is not shown to the referrer.
    const view = (r: any) => ({
      id: r.id, message: r.message, note: r.note, createdAt: r.created_at, expiresAt: r.expires_at, answeredAt: r.answered_at,
      person: { id: r.requester_id, name: r.name, headline: r.headline, avatarUrl: r.avatar_url },
      job: { id: r.job_id, title: r.title, listed: r.is_platform }, company: { id: r.company_id, name: r.company_name },
    });
    return {
      requestsToMe: rows.filter((r) => r.status === "pending").map(view),
      referredByMe: rows.filter((r) => r.status === "accepted").map(view),
      mine: await myAsks(u.id),
    };
  });

  app.post("/referrals/:id/answer", { schema: doc({ tags, summary: "Agree to refer someone, with an optional note, or decline", body: ReferralAnswerSchema }) }, async (req) => {
    const u = requireVerified(req);
    const id = params(req.params);
    const b = parse(ReferralAnswerSchema, req.body);
    const [found] = await db<any[]>`SELECT * FROM referrals WHERE id = ${id} AND referrer_id = ${u.id}`;
    if (!found) throw notFound("Request");
    const job = await loadJob(db, found.job_id);
    if (b.accept) await assertCleanText(db, u.id, [{ field: "note", text: b.note }], "comment");
    await db.begin(async (tx) => {
      await lockReferrals(tx, found.requester_id);
      const [r] = await tx<any[]>`SELECT * FROM referrals WHERE id = ${id} FOR UPDATE`;
      if (!r || r.status !== "pending" || new Date(r.expires_at) <= new Date()) throw conflict("This request is no longer open");
      const me = await nameOf(tx, u.id);
      if (!b.accept) {
        await tx`UPDATE referrals SET status = 'declined', answered_at = now() WHERE id = ${id}`;
        await notify(tx, [r.requester_id], "referral_answered", { text: notAvailableText(me, job.title), link: `/jobs/${job.id}`, jobId: job.id });
        return;
      }
      if (job.status !== "open" || job.company_status !== "active") throw conflict("This job is no longer open");
      if (!(await canStillRefer(tx, r))) throw forbidden("You can refer people only while your current job at this company is verified");
      await tx`UPDATE referrals SET status = 'accepted', note = ${b.note || null}, answered_at = now() WHERE id = ${id}`;
      if (job.is_platform) {
        // They need to talk to each other, and chats need both to follow each other (DM1). The page says so before they agree.
        await tx`INSERT INTO follows (follower_user_id, target_type, target_id) VALUES (${u.id}, 'user', ${r.requester_id}) ON CONFLICT DO NOTHING`;
        await notify(tx, [r.requester_id], "referral_answered", {
          text: `${me} agreed to refer you for ${job.title} at ${job.employer_name}, through the company's own process. Message them to sort out the details.`,
          link: `/messages/${u.id}`, jobId: job.id,
        });
        return;
      }
      const attached = await attachToApplication(tx, r, { requester: await nameOf(tx, r.requester_id), referrer: me });
      await notify(tx, [r.requester_id], "referral_answered", {
        text: attached
          ? `${me} agreed to refer you for ${job.title} at ${job.company_name}. The recruiter now sees it on your application.`
          : `${me} agreed to refer you for ${job.title} at ${job.company_name}. Apply now and the recruiter will see it.`,
        link: `/jobs/${job.id}`, jobId: job.id,
      });
    });
    return { ok: true };
  });

  app.delete("/referrals/:id", { schema: doc({ tags, summary: "Withdraw my request while it is waiting for a reply" }) }, async (req) => {
    const u = requireUser(req);
    const r = await db`UPDATE referrals SET status = 'withdrawn', answered_at = now() WHERE id = ${params(req.params)} AND requester_id = ${u.id} AND status = 'pending'`;
    if (!r.count) throw notFound("Request");
    return { ok: true };
  });

  app.put("/referrals/:id/mark", { schema: doc({ tags, summary: "Listed jobs: keep my own record that I was referred on the employer's side", body: ReferralMarkSchema }) }, async (req) => {
    const u = requireUser(req);
    const b = parse(ReferralMarkSchema, req.body);
    const r = await db`UPDATE referrals r SET marked_referred_at = ${b.referred ? db`now()` : null} FROM jobs j JOIN companies c ON c.id = j.company_id
      WHERE r.id = ${params(req.params)} AND r.requester_id = ${u.id} AND r.status = 'accepted' AND j.id = r.job_id AND c.is_platform`;
    if (!r.count) throw notFound("Referral");
    return { ok: true };
  });
}
