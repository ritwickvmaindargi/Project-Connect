import { sharedCompanies } from "./recommendations.js";
import { messageBlocker, unreadChats } from "./messages.js";
import type { FastifyInstance } from "fastify";
import { CertificationSchema, ConfirmAge18Schema, EducationSchema, LIMITS, OpenToWorkSchema, ProfileUpdateSchema, SkillParam } from "@connect/shared";
import { config } from "../config.js";
import { requireAdult, requireUser, type AuthUser } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import { badRequest, conflict, notFound } from "../lib/errors.js";
import { notify } from "../lib/notify.js";
import { buildProfile, profileGaps } from "../lib/profile.js";
import { assertCleanText, assertNoPersonalVideo } from "../lib/posts.js";
import { isGoogleListed } from "../lib/google.js";
import { doc, params, parse } from "../lib/validate.js";
import { SESSION_COOKIE } from "../lib/auth.js";

const tags = ["profile"];

/** EMP-04: "Share to feed" creates an Achievement post (POST-02). Needs a verified email, like any post (ACC-01). */
async function shareAchievement(db: any, u: AuthUser, kind: "education" | "certification", entryId: string, note: string | null | undefined) {
  if (!u.emailVerified) return { shared: false, shareError: "Verify your email to share to the feed" };
  // R1: a note that fails the text filters is not shared; the entry itself is still saved.
  try { assertNoPersonalVideo([{ field: "shareNote", text: note }]); await assertCleanText(db, u.id, [{ field: "shareNote", text: note }], "achievement"); }
  catch (e: any) { return { shared: false, shareError: e.message as string }; }
  const [p] = await db`INSERT INTO posts (type, author_user_id, body, ${db(kind === "education" ? "education_id" : "certification_id")}, published_at)
    VALUES ('achievement', ${u.id}, ${note ?? ""}, ${entryId}, now()) RETURNING id`;
  return { shared: true, postId: p.id as string };
}

export default async function profileRoutes(app: FastifyInstance) {
  const db = app.db;

  /** Q6: link a certification to the catalogue (picked from the list, or typed with the exact list name). */
  async function withCatalog<T extends { catalogId?: number | null; name: string; issuer: string }>(b: T) {
    if (b.catalogId) {
      const [c] = await db`SELECT id, name, issuer FROM cert_catalog WHERE id = ${b.catalogId} AND active`;
      if (!c) throw badRequest("Unknown certification");
      return { ...b, catalogId: c.id as number, name: c.name as string, issuer: c.issuer as string };
    }
    const [m] = await db`SELECT id FROM cert_catalog WHERE lower(name) = lower(${b.name}) AND active`;
    return { ...b, catalogId: (m?.id as number) ?? null };
  }

  app.get("/me", { schema: doc({ tags, summary: "Current account, profile and company memberships" }) }, async (req) => {
    const u = requireUser(req);
    const profile = await buildProfile(db, u.id, { viewerId: u.id, self: true });
    const memberships = await db`
      SELECT m.company_id, m.role, c.name, c.verification_status, c.type FROM company_members m JOIN companies c ON c.id = m.company_id
      WHERE m.user_id = ${u.id} ORDER BY c.name`;
    const [unread] = await db<{ n: number }[]>`SELECT count(*)::int AS n FROM notifications WHERE user_id = ${u.id} AND read_at IS NULL`;
    const [told] = await db<{ at: Date | null; google_at: Date | null }[]>`SELECT profile_views_told_at AS at, google_listing_told_at AS google_at FROM users WHERE id = ${u.id}`;
    const unreadMessages = u.platformRole === "user" ? await unreadChats(db, u.id) : 0;
    return {
      account: { id: u.id, email: u.email, emailVerified: u.emailVerified, adultConfirmed: u.adultConfirmed, platformRole: u.platformRole },
      profile,
      applyReadiness: await profileGaps(db, u.id),
      memberships: memberships.map((m) => ({ companyId: m.company_id, role: m.role, name: m.name, verificationStatus: m.verification_status, type: m.type })),
      unreadNotifications: unread.n,
      unreadMessages,
      profileViewsNotice: u.platformRole === "user" && !told.at, // not told yet that profile visits are shown (PV2)
      googleListingNotice: u.platformRole === "user" && !told.google_at, // not told yet that profiles can appear on Google (GS6)
    };
  });

  app.patch("/me/profile", { schema: doc({ tags, summary: "Update profile fields (EMP-01)", body: ProfileUpdateSchema }) }, async (req) => {
    const u = requireUser(req);
    const b = parse(ProfileUpdateSchema, req.body);
    if (b.primaryRoleId) {
      const [r] = await db`SELECT 1 FROM roles WHERE id = ${b.primaryRoleId} AND active`;
      if (!r) throw badRequest("Unknown role");
    }
    if (b.careerStage && b.careerStage !== "working") {
      // 17 Dec: Freshers and Students have no work experience, so the switch needs an empty experience list.
      const [e] = await db`SELECT 1 FROM employment_entries WHERE user_id = ${u.id} LIMIT 1`;
      if (e) {
        const label = b.careerStage === "student" ? "Student" : "Fresher";
        throw badRequest(`A ${label} has no work experience. Remove your work experience entries first, or stay a Working professional.`,
          [{ field: "careerStage", message: `Remove your work experience to become a ${label}` }]);
      }
    }
    if (b.locationId) {
      const [l] = await db`SELECT 1 FROM locations WHERE id = ${b.locationId} AND active`;
      if (!l) throw badRequest("Unknown location");
    }
    await db.begin(async (tx) => {
      const fields: Record<string, unknown> = {};
      const map: Record<string, string> = {
        name: "name", headline: "headline", locationId: "location_id", industry: "industry",
        primaryRoleId: "primary_role_id", summary: "summary", careerStage: "career_stage", phone: "phone",
      };
      for (const [k, col] of Object.entries(map)) if ((b as any)[k] !== undefined) fields[col] = (b as any)[k];
      // A listed role or "my role is not listed" with the person's own words: setting one clears the other.
      if (b.primaryRoleId) fields.custom_role = null;
      else if (b.customRole !== undefined) { fields.custom_role = b.customRole; if (b.customRole) fields.primary_role_id = null; }
      if (Object.keys(fields).length) {
        await tx`UPDATE employee_profiles SET ${tx(fields as any)}, updated_at = now() WHERE user_id = ${u.id}`;
      }
      if (b.skillIds) {
        const ids = [...new Set(b.skillIds)];
        const valid = await tx`SELECT id FROM skills WHERE id = ANY(${ids}) AND active`;
        if (valid.length !== ids.length) throw badRequest("Unknown skill");
        await tx`DELETE FROM profile_skills WHERE user_id = ${u.id}`;
        if (ids.length) await tx`INSERT INTO profile_skills ${tx(ids.map((skill_id) => ({ user_id: u.id, skill_id })))}`;
      }
    });
    return buildProfile(db, u.id, { viewerId: u.id, self: true });
  });

  // 23 Dec: "How well do I fit?" on a job offers its missing skills, so someone who has one adds it with one tap (HF4).
  app.put("/me/skills/:skillId", { schema: doc({ tags, summary: "Add one skill to my profile" }) }, async (req) => {
    const u = requireUser(req);
    const { skillId } = parse(SkillParam, req.params);
    const [s] = await db`SELECT 1 FROM skills WHERE id = ${skillId} AND active`;
    if (!s) throw notFound("Skill");
    await db.begin(async (tx) => {
      // Lock the profile so two quick taps cannot go past the limit.
      await tx`SELECT 1 FROM employee_profiles WHERE user_id = ${u.id} FOR UPDATE`;
      const [mine] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM profile_skills WHERE user_id = ${u.id} AND skill_id <> ${skillId}`;
      if (mine.n >= LIMITS.skillsMax) throw badRequest(`Your profile already has ${LIMITS.skillsMax} skills. Remove one first.`);
      await tx`INSERT INTO profile_skills (user_id, skill_id) VALUES (${u.id}, ${skillId}) ON CONFLICT DO NOTHING`;
    });
    return { ok: true };
  });

  app.put("/me/open-to-work", { schema: doc({ tags, summary: "Set Open to work and preferences (EMP-06)", body: OpenToWorkSchema }) }, async (req) => {
    const u = requireUser(req);
    const b = parse(OpenToWorkSchema, req.body);
    if (b.openToWork) requireAdult(u); // Open to work is job seeking, so it needs 18 or over (21 Dec)
    await db`UPDATE employee_profiles SET open_to_work = ${b.openToWork}, otw_role_ids = ${b.roleIds}, otw_location_ids = ${b.locationIds}, updated_at = now() WHERE user_id = ${u.id}`;
    return { ok: true };
  });

  // Ritwick, 21 Dec: sign-up needs 16, applying for jobs needs 18. Asked once, the first time it matters.
  app.post("/me/confirm-age-18", { schema: doc({ tags, summary: "Confirm I am 18 or over, which applying for jobs needs (asked once)", body: ConfirmAge18Schema }) }, async (req) => {
    const u = requireUser(req);
    parse(ConfirmAge18Schema, req.body);
    if (!u.adultConfirmed) {
      await db.begin(async (tx) => {
        await tx`UPDATE users SET adult_confirmed_at = now() WHERE id = ${u.id} AND adult_confirmed_at IS NULL`;
        await tx`INSERT INTO consents (user_id, kind, version) VALUES (${u.id}, 'age18', ${config.termsVersion})`;
      });
    }
    return { ok: true };
  });

  // Education and certifications (EMP-03). Education has an optional "Share to feed" (EMP-04).
  app.post("/me/education", { schema: doc({ tags, summary: "Add an education entry (self-declared)", body: EducationSchema }) }, async (req, reply) => {
    const u = requireUser(req);
    const b = parse(EducationSchema, req.body);
    const [row] = await db`INSERT INTO education (user_id, institution, degree, field, start_year, end_year)
      VALUES (${u.id}, ${b.institution}, ${b.degree}, ${b.field ?? null}, ${b.startYear}, ${b.endYear ?? null}) RETURNING id`;
    reply.code(201);
    return { id: row.id, ...(b.shareToFeed ? await shareAchievement(db, u, "education", row.id, b.shareNote) : {}) };
  });
  app.put("/me/education/:id", { schema: doc({ tags, summary: "Edit an education entry", body: EducationSchema }) }, async (req) => {
    const u = requireUser(req);
    const id = params(req.params);
    const b = parse(EducationSchema, req.body);
    const r = await db`UPDATE education SET institution = ${b.institution}, degree = ${b.degree}, field = ${b.field ?? null}, start_year = ${b.startYear}, end_year = ${b.endYear ?? null}
      WHERE id = ${id} AND user_id = ${u.id}`;
    if (!r.count) throw notFound("Education entry");
    return { ok: true };
  });
  app.delete("/me/education/:id", { schema: doc({ tags, summary: "Delete an education entry" }) }, async (req) => {
    const u = requireUser(req);
    const r = await db`DELETE FROM education WHERE id = ${params(req.params)} AND user_id = ${u.id}`;
    if (!r.count) throw notFound("Education entry");
    return { ok: true };
  });
  // Phase 3: a certification is posted to the feed as an Achievement as soon as it is added (Q5).
  app.post("/me/certifications", { schema: doc({ tags, summary: "Add a certification (self-declared). It is posted to the feed automatically.", body: CertificationSchema }) }, async (req, reply) => {
    const u = requireUser(req);
    const b = await withCatalog(parse(CertificationSchema, req.body));
    if (b.expiresOn && b.expiresOn < b.issuedOn) throw badRequest("Expiry date is before the issue date", [{ field: "expiresOn", message: "Expiry date is before the issue date" }]);
    const [row] = await db`INSERT INTO certifications (user_id, catalog_id, name, issuer, issued_on, expires_on, credential_ref)
      VALUES (${u.id}, ${b.catalogId}, ${b.name}, ${b.issuer}, ${b.issuedOn}, ${b.expiresOn ?? null}, ${b.credentialRef ?? null}) RETURNING id`;
    reply.code(201);
    const shared = await shareAchievement(db, u, "certification", row.id, b.shareNote);
    // Celebratory notification for the person who earned it.
    await notify(db, [u.id], "certification_added", {
      text: `Congratulations on your ${b.name} certification!${shared.shared ? " We've shared it on your feed so your followers can see it." : ""}`,
      link: shared.shared ? `/posts/${shared.postId}` : `/me`, certificationId: row.id, celebrate: "certification",
    });
    return { id: row.id, ...shared };
  });
  app.put("/me/certifications/:id", { schema: doc({ tags, summary: "Edit a certification", body: CertificationSchema }) }, async (req) => {
    const u = requireUser(req);
    const b = await withCatalog(parse(CertificationSchema, req.body));
    if (b.expiresOn && b.expiresOn < b.issuedOn) throw badRequest("Expiry date is before the issue date", [{ field: "expiresOn", message: "Expiry date is before the issue date" }]);
    const [own] = await db`SELECT course_badge_id FROM certifications WHERE id = ${params(req.params)} AND user_id = ${u.id}`;
    if (own?.course_badge_id) throw conflict("Certifications from passed courses are verified by the platform and cannot be edited");
    const r = await db`UPDATE certifications SET catalog_id = ${b.catalogId}, name = ${b.name}, issuer = ${b.issuer}, issued_on = ${b.issuedOn}, expires_on = ${b.expiresOn ?? null}, credential_ref = ${b.credentialRef ?? null}
      WHERE id = ${params(req.params)} AND user_id = ${u.id}`;
    if (!r.count) throw notFound("Certification");
    return { ok: true };
  });
  app.delete("/me/certifications/:id", { schema: doc({ tags, summary: "Delete a certification" }) }, async (req) => {
    const u = requireUser(req);
    const r = await db`DELETE FROM certifications WHERE id = ${params(req.params)} AND user_id = ${u.id}`;
    if (!r.count) throw notFound("Certification");
    return { ok: true };
  });

  app.get("/users/:id", { schema: doc({ tags, summary: "Public profile, with Open to work only for permitted viewers", auth: false }) }, async (req) => {
    const id = params(req.params);
    const viewer = req.user?.id ?? null;
    // Admin and moderator accounts have no public profile.
    const [staff] = await db`SELECT 1 FROM users WHERE id = ${id} AND platform_role <> 'user'`;
    if (staff) throw notFound("Profile");
    const p = await buildProfile(db, id, { viewerId: viewer, self: viewer === id });
    if (!p || p.deleted || (p.suspended && viewer !== id)) throw notFound("Profile");
    let viewerFollows = false;
    if (viewer) {
      const [f] = await db`SELECT 1 FROM follows WHERE follower_user_id = ${viewer} AND target_type = 'user' AND target_id = ${id}`;
      viewerFollows = !!f;
    }
    // What the viewer can do about recommendations with this person (only people who worked together).
    let viewerRecommendation = null;
    if (viewer && viewer !== id) {
      const shared = await sharedCompanies(db, viewer, id);
      const [st] = await db`SELECT
        EXISTS (SELECT 1 FROM recommendations WHERE author_id = ${viewer} AND recipient_id = ${id}) AS given,
        EXISTS (SELECT 1 FROM recommendations WHERE author_id = ${id} AND recipient_id = ${viewer}) AS received,
        EXISTS (SELECT 1 FROM recommendation_requests WHERE requester_id = ${viewer} AND recommender_id = ${id} AND status = 'pending') AS asked,
        (SELECT id FROM recommendation_requests WHERE requester_id = ${id} AND recommender_id = ${viewer} AND status = 'pending' LIMIT 1) AS "theirRequestId"`;
      viewerRecommendation = { workedTogether: shared.length > 0, sharedCompanies: shared, ...st };
    }
    // Direct messages: the Message button shows when both people follow each other (staff never message).
    const viewerCanMessage = !!viewer && viewer !== id && req.user?.platformRole === "user" && !(await messageBlocker(db, viewer, id));
    return { ...p, viewerFollows, viewerCanMessage, viewerRecommendation, googleListed: await isGoogleListed(db, id) };
  });

  // ACC-04: data export and account deletion (DPDP Act / GDPR).
  app.get("/me/export", { schema: doc({ tags, summary: "Download all personal data as JSON (ACC-04)" }) }, async (req, reply) => {
    const u = requireUser(req);
    const [account] = await db`SELECT id, email, platform_role, email_verified_at, terms_accepted_at, age_confirmed_at, google_listing, created_at FROM users WHERE id = ${u.id}`;
    const data = {
      exportedAt: new Date().toISOString(),
      account,
      consents: await db`SELECT kind, version, at FROM consents WHERE user_id = ${u.id}`,
      profile: await buildProfile(db, u.id, { viewerId: u.id, self: true }),
      employmentAuditTrail: await db`SELECT action, before, after, at FROM audit_log WHERE target_type = 'employment_entry' AND target_id IN (SELECT id::text FROM employment_entries WHERE user_id = ${u.id}) ORDER BY at`,
      applications: await db`SELECT a.id, a.job_id, j.title AS job_title, a.note, a.status, a.rejection_reason, a.submitted_at, a.profile_snapshot FROM applications a JOIN jobs j ON j.id = a.job_id WHERE a.user_id = ${u.id}`,
      follows: await db`SELECT target_type, target_id, created_at FROM follows WHERE follower_user_id = ${u.id}`,
      blocks: await db`SELECT blocked_type, blocked_id, kind, created_at FROM blocks WHERE blocker_user_id = ${u.id}`,
      companyRoles: await db`SELECT company_id, role, created_at FROM company_members WHERE user_id = ${u.id}`,
      notifications: await db`SELECT type, payload, read_at, created_at FROM notifications WHERE user_id = ${u.id} ORDER BY created_at DESC`,
      posts: await db`SELECT id, type, author_company_id, title, body, status, published_at, edited_at, created_at FROM posts WHERE author_user_id = ${u.id} ORDER BY created_at DESC`,
      comments: await db`SELECT id, post_id, parent_id, as_company_id, body, status, edited_at, created_at FROM comments WHERE author_user_id = ${u.id} ORDER BY created_at DESC`,
      likes: await db`SELECT target_type, target_id, created_at FROM reactions WHERE user_id = ${u.id}`,
      mutedTopics: await db`SELECT topic_id FROM topic_mutes WHERE user_id = ${u.id}`,
      savedJobs: await db`SELECT job_id, created_at FROM saved_jobs WHERE user_id = ${u.id}`,
      offTopicFlags: await db`SELECT post_id, topic_id, created_at FROM post_flags WHERE user_id = ${u.id}`,
      photoTags: await db`SELECT post_id, removed_at, created_at FROM post_tags WHERE user_id = ${u.id}`,
      recommendationsWritten: await db`SELECT recipient_id, company_id, relationship, body, created_at, updated_at FROM recommendations WHERE author_id = ${u.id}`,
      recommendationsReceived: await db`SELECT author_id, company_id, relationship, body, highlighted, hidden, created_at FROM recommendations WHERE recipient_id = ${u.id}`,
      interviewInvites: await db`SELECT company_id, job_id, message, status, reply, created_at, answered_at FROM interview_invites WHERE candidate_id = ${u.id}`,
      recommendationRequests: await db`SELECT requester_id, recommender_id, company_id, message, status, created_at FROM recommendation_requests WHERE requester_id = ${u.id} OR recommender_id = ${u.id}`,
      referrals: await db`SELECT job_id, company_id, requester_id, referrer_id, message, note, status, created_at, answered_at FROM referrals WHERE requester_id = ${u.id} OR referrer_id = ${u.id}`,
      reportsFiled: await db`SELECT target_type, target_id, reason, details, status, created_at FROM reports WHERE reporter_id = ${u.id}`,
      messagesSent: await db`SELECT m.conversation_id, CASE WHEN c.user_a = ${u.id} THEN c.user_b ELSE c.user_a END AS to_user_id, m.body, m.status, m.created_at
                             FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.sender_id = ${u.id} ORDER BY m.created_at`,
      courses: await db`SELECT e.course_id, co.title, e.source, e.enrolled_at, e.finish_by, e.chapters_done_at, e.exam_closes_at
                        FROM course_enrolments e JOIN courses co ON co.id = e.course_id WHERE e.user_id = ${u.id}`,
      examAttempts: await db`SELECT e.course_id, a.started_at, a.submitted_at, a.score, a.passed
                             FROM course_exam_attempts a JOIN course_enrolments e ON e.id = a.enrolment_id WHERE e.user_id = ${u.id} ORDER BY a.started_at`,
      courseBadges: await db`SELECT course_id, issued_at, expires_at, score, verify_code, revoked_at FROM course_badges WHERE user_id = ${u.id}`,
      jobAlerts: await db`SELECT last_checked_at, covered_until, last_email_at FROM job_alerts WHERE user_id = ${u.id}`,
      profileVisitsMade: await db`SELECT viewed_user_id AS profile_user_id, viewed_at FROM profile_views WHERE viewer_user_id = ${u.id} ORDER BY viewed_at DESC`,
      profileVisitsReceived: await db`SELECT viewer_user_id, viewed_at FROM profile_views WHERE viewed_user_id = ${u.id} ORDER BY viewed_at DESC`,
      inviteLinks: await db`SELECT code, created_at, revoked_at FROM invite_links WHERE user_id = ${u.id}`,
    };
    reply.header("content-disposition", `attachment; filename="connect-export.json"`);
    return data;
  });

  app.delete("/me", { schema: doc({ tags, summary: "Delete my account (ACC-04)" }) }, async (req, reply) => {
    const u = requireUser(req);
    const soleOwner = await db`
      SELECT c.name FROM company_members m JOIN companies c ON c.id = m.company_id
      WHERE m.user_id = ${u.id} AND m.role = 'owner'
        AND NOT EXISTS (SELECT 1 FROM company_members o WHERE o.company_id = m.company_id AND o.role = 'owner' AND o.user_id <> ${u.id})`;
    if (soleOwner.length) throw conflict(`Transfer ownership of ${soleOwner.map((c) => c.name).join(", ")} before deleting your account`);
    await db.begin(async (tx) => {
      await tx`UPDATE applications SET status = 'withdrawn', updated_at = now() WHERE user_id = ${u.id} AND status IN ('applied','viewed','shortlisted','interview')`;
      await tx`DELETE FROM company_members WHERE user_id = ${u.id}`;
      await tx`DELETE FROM work_emails WHERE user_id = ${u.id}`;
      await tx`DELETE FROM follows WHERE follower_user_id = ${u.id} OR (target_type = 'user' AND target_id = ${u.id})`;
      await tx`DELETE FROM profile_skills WHERE user_id = ${u.id}`;
      await tx`DELETE FROM education WHERE user_id = ${u.id}`;
      await tx`DELETE FROM outside_employment WHERE user_id = ${u.id}`;
      await tx`DELETE FROM certifications WHERE user_id = ${u.id}`;
      await tx`DELETE FROM notifications WHERE user_id = ${u.id}`;
      // P10: personal posts and comments are deleted; blogs written for a company stay with the company.
      await tx`UPDATE posts SET status = 'deleted', deleted_at = now() WHERE author_user_id = ${u.id} AND author_company_id IS NULL AND status <> 'deleted'`;
      await tx`UPDATE comments SET status = 'deleted' WHERE author_user_id = ${u.id} AND as_company_id IS NULL`;
      await tx`DELETE FROM reactions WHERE user_id = ${u.id}`;
      await tx`DELETE FROM topic_mutes WHERE user_id = ${u.id}`;
      await tx`DELETE FROM post_tags WHERE user_id = ${u.id}`;
      await tx`DELETE FROM post_flags WHERE user_id = ${u.id}`;
      await tx`DELETE FROM saved_jobs WHERE user_id = ${u.id}`;
      await tx`DELETE FROM job_alerts WHERE user_id = ${u.id}`;
      await tx`DELETE FROM profile_views WHERE viewer_user_id = ${u.id} OR viewed_user_id = ${u.id}`;
      // Referrals: mine go, and so do ones I gave; anyone still waiting on me sees "not available".
      await tx`DELETE FROM referrals WHERE requester_id = ${u.id} OR (referrer_id = ${u.id} AND status <> 'pending')`;
      await tx`UPDATE referrals SET status = 'declined', answered_at = now() WHERE referrer_id = ${u.id}`;
      await tx`DELETE FROM media WHERE owner_user_id = ${u.id} AND purpose = 'avatar'`;
      // Privacy policy: direct messages you sent are removed from the other person's inbox, and your invite link stops working.
      await tx`UPDATE messages SET status = 'removed' WHERE sender_id = ${u.id}`;
      await tx`UPDATE invite_links SET revoked_at = now() WHERE user_id = ${u.id} AND revoked_at IS NULL`;
      await tx`UPDATE employee_profiles SET name = 'Deleted user', avatar_url = NULL, headline = NULL, summary = NULL, phone = NULL,
                 open_to_work = false, otw_role_ids = '{}', otw_location_ids = '{}' WHERE user_id = ${u.id}`;
      // Application snapshots are kept for the hiring company's records but stripped of contact details.
      await tx`UPDATE applications SET profile_snapshot = profile_snapshot - 'contact' WHERE user_id = ${u.id}`;
      await tx`UPDATE users SET status = 'deleted', deleted_at = now(), email = ${"deleted+" + u.id + "@deleted.invalid"},
                 password_hash = NULL, google_sub = NULL WHERE id = ${u.id}`;
      await tx`UPDATE sessions SET revoked_at = now() WHERE user_id = ${u.id}`;
      await audit(tx, u.id, "account.delete", "user", u.id);
    });
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true };
  });
}
