/**
 * Shared enums, limits and request schemas used by the API (validation + OpenAPI)
 * and by the web app (forms). Kept in a single file so it can be imported as
 * TypeScript source from both NodeNext (api) and bundler (web) builds.
 */
import { z } from "zod";

// ---------------------------------------------------------------------------
// Enums (BRD s.5, s.7, s.8)
// ---------------------------------------------------------------------------
/** Industries (17 Dec: more than IT and Marketing). Adding one needs a migration that widens the industry CHECKs. */
export const INDUSTRIES = [
  "it", "marketing", "hr", "finance", "sales", "operations", "consulting", "healthcare", "education", "engineering", "media", "legal",
  // 30 Dec: every field of work, not only office jobs.
  "arts", "hospitality", "retail", "construction", "agriculture", "energy", "transport", "government", "nonprofit",
  "science", "sports", "fashion", "beauty", "trades", "telecom",
] as const;
/** 17 Dec: Students and Freshers cannot add work experience; only Working professionals can. */
export const CAREER_STAGES = ["working", "fresher", "student"] as const;
export const CAREER_STAGE_LABELS: Record<(typeof CAREER_STAGES)[number], string> = { working: "Working professional", fresher: "Fresher", student: "Student" };
export const PLATFORM_ROLES = ["user", "moderator", "admin"] as const;
export const COMPANY_TYPES = ["company", "agency"] as const;
export const SIZE_BANDS = ["1-10", "11-50", "51-200", "201-1000", "1001-5000", "5000+"] as const;
export const COMPANY_ROLES = ["owner", "admin", "recruiter", "content_editor"] as const;
export const COMPANY_VERIFICATION = ["unverified", "under_review", "verified", "rejected"] as const;
export const WORK_MODES = ["onsite", "hybrid", "remote"] as const;
export const EMPLOYMENT_TYPES = ["full_time", "contract", "intern"] as const;
export const ENTRY_STATUSES = ["pending", "verified", "not_verified", "rejected"] as const;
export const EXIT_STATUSES = ["none", "requested", "verified", "not_verified", "rejected", "disputed"] as const;
export const JOB_STATUSES = ["draft", "open", "finalized", "deleted", "auto_closed"] as const;
export const HIRING_TYPES = ["direct", "on_behalf_of_client"] as const;
export const PAY_PERIODS = ["year", "month", "hour"] as const;
export const APPLICATION_STATUSES = [
  "applied",
  "viewed",
  "shortlisted",
  "interview",
  "hired",
  "rejected",
  "withdrawn",
  "expired",
  "position_finalized",
  "job_removed",
] as const;
export const ACTIVE_APPLICATION_STATUSES = ["applied", "viewed", "shortlisted", "interview"] as const;
/** 23 Dec: every rejection carries one of these, and the applicant sees it. Keep in step with the CHECK in migration 022. */
export const REJECTION_REASONS = [
  "missing_skills", "needs_experience", "overqualified", "location_or_visa", "salary_or_notice", "interview", "closer_match", "role_on_hold",
] as const;
export type RejectionReason = (typeof REJECTION_REASONS)[number];
/** What the applicant reads. The recruiter's short labels are in LABELS.rejectionReason. */
export const REJECTION_REASON_MESSAGES: Record<RejectionReason, string> = {
  missing_skills: "The company was looking for skills it did not find in your application.",
  needs_experience: "The company was looking for more experience for this role.",
  overqualified: "Your experience goes beyond what this role needs.",
  location_or_visa: "Your location or work permit did not fit what this role needs.",
  salary_or_notice: "The salary or notice period did not match for this role.",
  interview: "The company chose someone else after the interviews.",
  closer_match: "Other applicants were a closer match for this role.",
  role_on_hold: "The role was filled or put on hold.",
};
export const REPORT_TARGETS = ["user", "company", "job", "post", "comment", "message"] as const;
export const REPORT_KINDS = ["report", "impersonation"] as const;
export const REPORT_STATUSES = ["open", "actioned", "dismissed"] as const;

export type Industry = (typeof INDUSTRIES)[number];
export type CompanyRole = (typeof COMPANY_ROLES)[number];
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];
export type JobStatus = (typeof JOB_STATUSES)[number];
export type EntryStatus = (typeof ENTRY_STATUSES)[number];
export type ExitStatus = (typeof EXIT_STATUSES)[number];

/** Company role rank: a role includes the powers of every lower rank, except content_editor which is separate. */
export const COMPANY_ROLE_RANK: Record<CompanyRole, number> = { owner: 3, admin: 2, recruiter: 1, content_editor: 0 };

// ---------------------------------------------------------------------------
// Notification events (NOT-02).
// ---------------------------------------------------------------------------
export const NOTIFICATION_TYPES = [
  "new_follower",
  "employment_approval_requested",
  "employment_approved",
  "employment_rejected",
  "employment_corrected",
  "employment_not_verified",
  "employment_reminder",
  "exit_requested",
  "exit_approved",
  "exit_rejected",
  "exit_corrected",
  "exit_recorded",
  "application_received",
  "application_status_changed",
  "application_expiring",
  "application_expired",
  "job_finalized",
  "job_deleted",
  "company_role_granted",
  "company_verified",
  "moderation_outcome",
  "post_commented",
  "comment_replied",
  "post_liked",
  "photo_tagged",
  "post_tagged",
  "post_off_topic",
  "agency_job_tagged",
  "post_reshared",
  "course_result",
  "certification_added",
  "recommendation_requested",
  "recommendation_received",
  "interview_invite",
  "interview_invite_answered",
  "invite_joined",
  "job_alerts",
  "referral_requested",
  "referral_answered",
  "referral_hired",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/**
 * Celebratory notifications (17 Dec 2026): good-news milestones get a highlighted card in Notifications
 * and a one-time "Congratulations" pop-up the next time the person opens the app.
 */
export const CELEBRATION_KINDS = ["course_passed", "certification", "shortlisted", "interview", "hired", "role_verified", "friend_joined"] as const;
export type CelebrationKind = (typeof CELEBRATION_KINDS)[number];
export const CELEBRATIONS: Record<CelebrationKind, { emoji: string; title: string }> = {
  course_passed: { emoji: "🎓", title: "Course passed!" },
  certification: { emoji: "🏅", title: "New certification!" },
  shortlisted: { emoji: "⭐", title: "You've been shortlisted!" },
  interview: { emoji: "🤝", title: "Interview invitation!" },
  hired: { emoji: "🎉", title: "You're hired!" },
  role_verified: { emoji: "✅", title: "Role verified!" },
  friend_joined: { emoji: "🙌", title: "A friend joined!" },
};
/** Pop-ups are shown only for celebrations from the last 30 days. */
export const CELEBRATION_POPUP_DAYS = 30;

// ---------------------------------------------------------------------------
// Limits and timings (configurable defaults, see docs/DECISIONS.md)
// ---------------------------------------------------------------------------
export const LIMITS = {
  summaryMax: 1000,
  skillsMax: 30,
  applicationNoteMax: 500,
  salaryMaxRatio: 2, // A4
  applicationExpiryDays: 30, // APP-03
  applicationWarnDay: 23, // APP-03
  replyScoreWindowDays: 180, // RP4: applications from the last 6 months count
  replyScoreGraceDays: 14, // RP3: an unanswered application counts against the company after this long
  replyScoreMinApplications: 5, // RP5: no score until this many applications count
  approvalTimeoutDays: 14, // VER-04
  approvalReminderDay: 7, // VER-04
  exitDisputeDays: 14, // VER-03
  maxResubmits: 3, // VER-05
  jobAutoCloseDays: 60, // A1 / JOB-09
  minAge: 18, // A6
  diaryMax: 500, // POST-01
  achievementNoteMax: 500, // POST-02
  blogMax: 50000, // POST-04
  blogTitleMax: 200,
  commentMax: 1000, // CMT-01
  dailyDiaries: 2, // POST-01, A5; lowered from 3 at the product owner's request (R4). Reshares count toward it too (17 Dec).
  dailyCompanyPosts: 2, // POST-05, A5; lowered from 3 to match people (Ritwick, 17 Dec)
  editWindowMinutes: 15, // POST-06, CMT-02
  postDayTimeZone: "Asia/Kolkata", // P3: "per day" means a calendar day in India time
  imageMaxBytes: 10 * 1024 * 1024, // POST-03: up to 10 MB each
  teamPhotosMax: 10, // POST-03
  teamPhotoCaptionMax: 500, // POST-03
  teamPhotoTagsMax: 20, // POST-03
  diaryTagsMax: 10, // 17 Dec: people tagged in one diary
  requiredCertsMax: 2, // Phase 3: must-have certifications per job
  courseFinishMonths: 3, // Courses Q14 (Ritwick 21 Dec): chapters must be finished within 3 months of enrolling
  courseExamWindowMonths: 3, // Courses (Ritwick 17 Dec): exam within 3 months of finishing the chapters; content open until then
  courseAttemptsIncluded: 3, // Courses Q5
  courseRetakeWaitHours: 24, // Courses Q5
  courseRetakePackAttempts: 3, // Courses Q5: a retake pack costs 25% of the course price
  courseRetakePackPercent: 25,
  courseBadgeYears: 2, // Courses Q6: every badge expires 2 years after it is earned
  messageMax: 2000, // Direct messages (17 Dec): text only
  messagesPerHour: 60, // Direct messages: per sender, to slow down spam
  courseRenewalPercent: 25, // Courses Q13 (Ritwick 21 Dec): renewal costs 25% of the course price
  courseExamGraceSeconds: 60, // late submissions within this grace are still scored
  courseChaptersMax: 50,
  courseQuestionOptionsMax: 6,
  recommendationMin: 50, // 17 Dec (guess): a recommendation says something real
  recommendationMax: 3000,
  recommendationRequestNoteMax: 500,
  highlightedRecommendations: 4, // 17 Dec (Ritwick): at most 4 highlighted on a profile
  inviteMessageMax: 1000, // Find candidates (19 Dec): the recruiter's note with an interview invite
  inviteReplyMax: 500,
  inviteExpiryDays: 14, // Find candidates: an unanswered invite lapses after 14 days (confirmed by Ritwick, 21 Dec)
  invitesPerDay: 5, // Find candidates: per recruiter, per India calendar day (Ritwick 19 Dec, was 20)
  reinviteAfterDays: 30, // Find candidates: after a "No thanks", the same company waits 30 days (confirmed by Ritwick, 21 Dec)
  candidateCertFiltersMax: 2,
  rejectionSkillsMax: 5, // 23 Dec (guess): missing skills named with a rejection
  rejectionCoursesMax: 2,
  referralNoteMax: 500, // Referrals (23 Dec): the ask, and the referrer's line for the recruiter
  referralExpiryDays: 7, // Referrals: no reply after 7 days counts as "not available"
  referralAsksPerDay: 5, // Referrals (guess): per person, per India calendar day
  profileViewDays: 90, // Who viewed your profile (26 Dec, guess): visits are shown, and kept, this long
  seoPageMinJobs: 5, // Role and city job pages (29 Dec): fewer open jobs than this and Google is told not to list the page
  offTopicFlagThreshold: 20, // Q4: readers' off-topic flags before a post leaves its topic (raised from 3, Ritwick 17 Dec)
} as const;

export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const MEDIA_PURPOSES = ["avatar", "logo", "team_photo", "blog_image"] as const;
/** Path of an uploaded image as served through the web app's /api rewrite. */
export const MEDIA_PATH_RE = /^\/api\/media\/[0-9a-f-]{36}$/;

// ---------------------------------------------------------------------------
// Request schemas
// ---------------------------------------------------------------------------
const email = z.string().trim().toLowerCase().email().max(254);
const password = z.string().min(10, "Use at least 10 characters").max(200);
const id = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

export const InviteCode = z.string().trim().regex(/^[A-Za-z0-9_-]{6,40}$/, "Invalid invite code");
export const SignupSchema = z.object({
  email,
  password,
  name: z.string().trim().min(1).max(100),
  careerStage: z.enum(CAREER_STAGES),
  confirmAge18: z.literal(true, { error: "You must be 18 or over to join" }),
  acceptTerms: z.literal(true, { error: "You must accept the terms and privacy policy" }),
  /** Code from a friend's invite link (/signup?invite=...). An unknown or turned-off code is ignored, not an error. */
  inviteCode: InviteCode.optional(),
});
/** Ritwick, 21 Dec: sign-up is now 18+ only. This one-time tick remains only for accounts that joined when sign-up was 16+. */
export const ConfirmAge18Schema = z.object({ confirmAge18: z.literal(true, { error: "Confirm that you are 18 or over" }) });
export const LoginSchema = z.object({ email, password: z.string().min(1).max(200) });
export const GoogleLoginSchema = z.object({
  idToken: z.string().min(10),
  careerStage: z.enum(CAREER_STAGES).optional(),
  confirmAge18: z.boolean().optional(),
  acceptTerms: z.boolean().optional(),
  inviteCode: InviteCode.optional(),
});
/** Continue with Google or LinkedIn, new account: the provider gave name and email; the person adds the sign-up details. */
export const SocialCompleteSchema = z.object({
  token: z.string().min(20).max(200),
  careerStage: z.enum(CAREER_STAGES),
  confirmAge18: z.literal(true, { error: "You must be 18 or over to join" }),
  acceptTerms: z.literal(true, { error: "You must accept the terms and privacy policy" }),
  inviteCode: InviteCode.optional(),
});
export const TokenSchema = z.object({ token: z.string().min(10).max(200) });
export const ForgotPasswordSchema = z.object({ email });
export const ResetPasswordSchema = z.object({ token: z.string().min(10).max(200), password });
export const ChangePasswordSchema = z.object({ currentPassword: z.string().min(1), newPassword: password });

export const ProfileUpdateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  headline: z.string().trim().max(160).nullable().optional(),
  locationId: z.number().int().positive().nullable().optional(),
  industry: z.enum(INDUSTRIES).nullable().optional(),
  primaryRoleId: z.number().int().positive().nullable().optional(),
  /** "My role is not listed": the person's own role in their words. Choosing a listed role clears it. */
  customRole: z.string().trim().min(2, "Describe your role").max(80).nullable().optional(),
  skillIds: z.array(z.number().int().positive()).max(LIMITS.skillsMax).optional(),
  summary: z.string().max(LIMITS.summaryMax).nullable().optional(),
  careerStage: z.enum(CAREER_STAGES).optional(),
  phone: z.string().trim().max(30).nullable().optional(),
});
export const SkillParam = z.object({ skillId: z.coerce.number().int().positive().max(2147483647) });
export const OpenToWorkSchema = z.object({
  openToWork: z.boolean(),
  roleIds: z.array(z.number().int().positive()).max(10).default([]),
  locationIds: z.array(z.number().int().positive()).max(10).default([]),
});

/**
 * Find candidates (19 Dec 2026): experience levels a recruiter can filter by. Years are counted from the person's
 * work history (overlapping jobs counted once); Students and Freshers are their own levels.
 */
export const EXPERIENCE_LEVELS = ["student", "fresher", "entry", "mid", "senior", "lead"] as const;
export type ExperienceLevel = (typeof EXPERIENCE_LEVELS)[number];
export const EXPERIENCE_LEVEL_INFO: Record<ExperienceLevel, { label: string; minYears?: number; maxYears?: number }> = {
  student: { label: "Student" },
  fresher: { label: "Fresher" },
  entry: { label: "Entry (under 2 years)", minYears: 0, maxYears: 2 },
  mid: { label: "Mid (2 to 5 years)", minYears: 2, maxYears: 5 },
  senior: { label: "Senior (5 to 10 years)", minYears: 5, maxYears: 10 },
  lead: { label: "Lead (10+ years)", minYears: 10 },
};
const csvInts = z
  .union([z.string(), z.array(z.string())])
  .transform((v) => (Array.isArray(v) ? v : v.split(",")).map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0))
  .optional();
export const CandidateSearchSchema = z
  .object({
    companyId: id,
    locationId: z.coerce.number().int().positive().optional(),
    country: z.string().trim().length(2).toUpperCase().optional(),
    roleId: z.coerce.number().int().positive().optional(),
    certIds: csvInts.refine((v) => !v || v.length <= LIMITS.candidateCertFiltersMax, { message: `Choose up to ${LIMITS.candidateCertFiltersMax} certifications` }),
    level: z.enum(EXPERIENCE_LEVELS).optional(),
    q: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
  })
  .refine((v) => v.locationId || v.country, { message: "Choose a region (a country or a city)", path: ["locationId"] });
export const InviteCreateSchema = z.object({
  companyId: id,
  candidateId: id,
  jobId: id.nullable().optional(),
  message: z.string().trim().min(20, "Write a short note (at least 20 characters) so they know why you are reaching out").max(LIMITS.inviteMessageMax),
});
export const InviteAnswerSchema = z.object({
  accept: z.boolean(),
  reply: z.string().trim().max(LIMITS.inviteReplyMax).nullable().optional(),
});
export const INVITE_STATUSES = ["pending", "accepted", "declined", "withdrawn", "expired"] as const;

/** EMP-04: optional "Share to feed" on education and certification entries creates an Achievement post. */
const shareFields = {
  shareToFeed: z.boolean().optional(),
  shareNote: z.string().trim().max(LIMITS.achievementNoteMax).nullable().optional(),
};
export const EducationSchema = z
  .object({
    ...shareFields,
    institution: z.string().trim().min(1).max(200),
    degree: z.string().trim().min(1).max(120),
    field: z.string().trim().max(120).nullable().optional(),
    startYear: z.number().int().min(1950).max(2100),
    endYear: z.number().int().min(1950).max(2100).nullable().optional(),
  })
  .refine((v) => v.endYear == null || v.endYear >= v.startYear, { message: "End year is before start year", path: ["endYear"] });
/** Phase 3: every certification is posted to the feed as an Achievement; shareNote is the optional note on that post. */
export const CertificationSchema = z.object({
  shareNote: shareFields.shareNote,
  catalogId: z.number().int().positive().nullable().optional(), // from the certification list (needed for must-have matching)
  name: z.string().trim().min(1).max(200),
  issuer: z.string().trim().min(1).max(200),
  issuedOn: isoDate,
  expiresOn: isoDate.nullable().optional(),
  credentialRef: z.string().trim().max(500).nullable().optional(),
});

export const CompanyCreateSchema = z.object({
  name: z.string().trim().min(2).max(160),
  type: z.enum(COMPANY_TYPES),
  industry: z.enum(INDUSTRIES),
  sizeBand: z.enum(SIZE_BANDS),
  website: z.string().trim().url().max(300),
  domain: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/, "Enter a domain like example.com"),
  hqLocationId: z.number().int().positive().nullable().optional(),
  about: z.string().max(5000).nullable().optional(),
  // The creator's own employment entry at this company; it is verified when they verify the domain.
  yourTitle: z.string().trim().min(1).max(160),
  yourEmploymentType: z.enum(EMPLOYMENT_TYPES).default("full_time"),
  yourStartDate: isoDate,
});
export const CompanyUpdateSchema = CompanyCreateSchema.omit({ domain: true, type: true, yourTitle: true, yourEmploymentType: true, yourStartDate: true }).partial();
export const WorkEmailStartSchema = z.object({ workEmail: email });
export const WorkEmailConfirmSchema = z.object({ code: z.string().regex(/^\d{6}$/) });
export const CompanyPolicySchema = z.object({
  noticePeriodDays: z.number().int().min(0).max(365).nullable(),
  buyoutAllowed: z.boolean().nullable(),
  workMode: z.enum(WORK_MODES).nullable(),
  probationMonths: z.number().int().min(0).max(24).nullable(),
  relocationSupport: z.boolean().nullable(),
  defaultVisaSponsorship: z.boolean().nullable(),
  defaultHiringForeigners: z.boolean().nullable(),
});
export const MemberRoleSchema = z.object({ userId: id, role: z.enum(COMPANY_ROLES) });
export const TransferOwnershipSchema = z.object({ userId: id });

export const EmploymentCreateSchema = z
  .object({
    companyId: id,
    title: z.string().trim().min(1).max(160),
    employmentType: z.enum(EMPLOYMENT_TYPES),
    location: z.string().trim().max(160).nullable().optional(),
    startDate: isoDate,
    endDate: isoDate.nullable().optional(),
    isCurrent: z.boolean(),
  })
  .refine((v) => v.isCurrent || v.endDate, { message: "Add an end date or mark as current", path: ["endDate"] })
  .refine((v) => !v.endDate || v.endDate >= v.startDate, { message: "End date is before start date", path: ["endDate"] });
/**
 * 21 Dec (Ritwick): a job at a company that is not on Cohort yet. It cannot go to the company for approval,
 * so it shows as "Pending verification" until it is moved to the company once the company joins.
 */
const outsideEmploymentFields = {
  companyName: z.string().trim().min(1, "Enter the company name").max(160),
  title: z.string().trim().min(1, "Enter your title").max(160),
  employmentType: z.enum(EMPLOYMENT_TYPES),
  location: z.string().trim().max(160).nullable().optional(),
  startDate: isoDate,
  endDate: isoDate.nullable().optional(),
  isCurrent: z.boolean(),
};
const datesOk = <T extends z.ZodType<{ isCurrent: boolean; startDate: string; endDate?: string | null }>>(s: T) =>
  s
    .refine((v) => v.isCurrent || v.endDate, { message: "Add an end date or mark as current", path: ["endDate"] })
    .refine((v) => !v.endDate || v.endDate >= v.startDate, { message: "End date is before start date", path: ["endDate"] });
/** Badge on work history at a company that is not on Cohort yet (Ritwick, 21 Dec). */
export const OUTSIDE_ENTRY_LABEL = "Pending verification";
export const OutsideEmploymentSchema = datesOk(z.object(outsideEmploymentFields));
/** Move a "Pending verification" job to a company that has joined Cohort: it becomes a normal entry for approval. */
export const OutsideEmploymentMoveSchema = z.object({ companyId: id });


export const EmploymentResubmitSchema = z.object({
  title: z.string().trim().min(1).max(160),
  employmentType: z.enum(EMPLOYMENT_TYPES),
  location: z.string().trim().max(160).nullable().optional(),
  startDate: isoDate,
});
export const EmploymentDecisionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve") }),
  z.object({ action: z.literal("reject"), reason: z.string().trim().min(3).max(500) }),
  z
    .object({ action: z.literal("correct"), title: z.string().trim().min(1).max(160).optional(), startDate: isoDate.optional() })
    .refine((v) => v.title || v.startDate, { message: "Propose a title or a start date" }),
]);
export const CorrectionResponseSchema = z.object({ accept: z.boolean() });
export const ExitRequestSchema = z.object({ endDate: isoDate });
export const ExitDecisionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve") }),
  z.object({ action: z.literal("reject"), reason: z.string().trim().min(3).max(500) }),
  z.object({ action: z.literal("correct"), endDate: isoDate }),
]);
export const ExitRecordSchema = z.object({ endDate: isoDate });
export const ExitDisputeSchema = z.object({ reason: z.string().trim().min(3).max(500) });

const jobBase = z.object({
  title: z.string().trim().min(3).max(160),
  roleId: z.number().int().positive(),
  description: z.string().trim().min(30).max(20000),
  locationIds: z.array(z.number().int().positive()).min(1).max(20),
  workMode: z.enum(WORK_MODES),
  employmentType: z.enum(EMPLOYMENT_TYPES),
  expMin: z.number().int().min(0).max(50),
  expMax: z.number().int().min(0).max(50),
  skillIds: z.array(z.number().int().positive()).max(30).default([]),
  openings: z.number().int().min(1).max(1000).default(1),
  salaryMin: z.number().int().positive().nullable(),
  salaryMax: z.number().int().positive().nullable(),
  currency: z.string().trim().length(3).toUpperCase().default("INR"),
  payPeriod: z.enum(PAY_PERIODS).default("year"),
  visaSponsorship: z.boolean().nullable(),
  hiringForeigners: z.boolean().nullable(),
  relocationSupport: z.boolean().nullable(),
  hiringType: z.enum(HIRING_TYPES).nullable().optional(),
  clientName: z.string().trim().max(160).nullable().optional(),
  // A3: an agency job on behalf of a client can tag the client's company page.
  clientCompanyId: id.nullable().optional(),
  requiredCertIds: z.array(z.number().int().positive()).max(LIMITS.requiredCertsMax, `Choose at most ${LIMITS.requiredCertsMax} must-have certifications`).default([]),
});
/** Drafts may be incomplete; publishing runs `publishProblems` (JOB-02). */
export const JobDraftSchema = jobBase.refine((v) => v.expMax >= v.expMin, { message: "Maximum experience is below minimum", path: ["expMax"] });
/** Partial update: defaults are dropped so a field left out stays as it is (zod 4 applies defaults inside optional). */
export const JobUpdateSchema = z.object(
  Object.fromEntries(Object.entries(jobBase.shape).map(([k, v]) => [k, (v instanceof z.ZodDefault ? (v.unwrap() as z.ZodType) : v).optional()])),
) as unknown as ReturnType<typeof jobBase.partial>;
/**
 * Jobs listed by the platform (20 Dec): a platform admin lists another employer's job, named by text, and people apply on
 * the employer's own site. Salary and visa fields are optional for these jobs; agency fields do not apply.
 */
const platformJobExtra = {
  employerName: z.string().trim().min(2).max(160),
  applyUrl: z.string().trim().max(1000).refine((u) => u.startsWith("https://") && z.string().url().safeParse(u).success, { message: "Use the employer's https:// job or careers page link" }),
};
const platformJobBase = jobBase.omit({ hiringType: true, clientName: true, clientCompanyId: true }).extend(platformJobExtra);
export const PlatformJobSchema = platformJobBase.refine((v) => v.expMax >= v.expMin, { message: "Maximum experience is below minimum", path: ["expMax"] });
export const PlatformJobUpdateSchema = z.object(
  Object.fromEntries(Object.entries(platformJobBase.shape).map(([k, v]) => [k, (v instanceof z.ZodDefault ? (v.unwrap() as z.ZodType) : v).optional()])),
) as unknown as ReturnType<typeof platformJobBase.partial>;
/** Real jobs from employers' public career boards (21 Dec): one board on a hiring tool, read once a day. DECISIONS JI1-JI9. */
export const JOB_BOARD_TOOLS = ["greenhouse", "lever", "ashby", "smartrecruiters"] as const;
export const JOB_BOARD_TOOL_LABELS: Record<(typeof JOB_BOARD_TOOLS)[number], string> = { greenhouse: "Greenhouse", lever: "Lever", ashby: "Ashby", smartrecruiters: "SmartRecruiters" };
export const JobSourceSchema = z.object({
  ats: z.enum(JOB_BOARD_TOOLS),
  board: z.string().trim().min(1, "Give the board name or careers page link").max(300),
  employerName: z.string().trim().min(2).max(160),
});
export const JobSourceUpdateSchema = z.object({ active: z.boolean().optional(), employerName: z.string().trim().min(2).max(160).optional() });
export const JobFinalizeSchema = z.object({ hiredCount: z.number().int().min(0).max(1000).nullable().optional() });

export interface JobPublishFields {
  salaryMin: number | null;
  salaryMax: number | null;
  currency: string | null;
  payPeriod: string | null;
  visaSponsorship: boolean | null;
  hiringForeigners: boolean | null;
  hiringType?: string | null;
  expMin?: number | null;
  expMax?: number | null;
}
/** JOB-02 / COM-07: returns human-readable problems that block publishing. */
export function publishProblems(j: JobPublishFields, opts: { isAgency: boolean; salaryMaxRatio?: number; payOptional?: boolean }): { field: string; message: string }[] {
  const ratio = opts.salaryMaxRatio ?? LIMITS.salaryMaxRatio;
  const p: { field: string; message: string }[] = [];
  // Jobs listed by the platform may leave pay and visa blank (Ritwick, 20 Dec); a range given must still be valid.
  const req = !opts.payOptional;
  if (req && j.salaryMin == null) p.push({ field: "salaryMin", message: "Minimum salary is required" });
  if (req && j.salaryMax == null) p.push({ field: "salaryMax", message: "Maximum salary is required" });
  if (!req && (j.salaryMin == null) !== (j.salaryMax == null)) p.push({ field: j.salaryMin == null ? "salaryMin" : "salaryMax", message: "Give both ends of the salary range, or leave both blank" });
  if (!j.currency) p.push({ field: "currency", message: "Currency is required" });
  if (!j.payPeriod) p.push({ field: "payPeriod", message: "Pay period is required" });
  if (j.salaryMin != null && j.salaryMax != null) {
    if (j.salaryMin > j.salaryMax) p.push({ field: "salaryMax", message: "Minimum salary must not exceed maximum" });
    else if (j.salaryMax > j.salaryMin * ratio)
      p.push({ field: "salaryMax", message: `Maximum salary must not exceed ${ratio} times the minimum` });
  }
  if (req && j.visaSponsorship == null) p.push({ field: "visaSponsorship", message: "State whether visa sponsorship is offered" });
  if (req && j.hiringForeigners == null) p.push({ field: "hiringForeigners", message: "State whether foreign nationals can be hired" });
  if (opts.isAgency && !j.hiringType) p.push({ field: "hiringType", message: "Agencies must mark the job Direct or On behalf of a client" });
  if (j.expMin != null && j.expMax != null && j.expMax < j.expMin) p.push({ field: "expMax", message: "Maximum experience is below minimum" });
  return p;
}

export const ApplySchema = z.object({ note: z.string().trim().max(LIMITS.applicationNoteMax).nullable().optional() });
const rejectionSkillIds = z.array(z.number().int().positive()).max(LIMITS.rejectionSkillsMax).default([]).transform((v) => [...new Set(v)]);
const skillsProblem = (reason: string | undefined, skillIds: number[]) =>
  reason === "missing_skills" ? (skillIds.length ? null : "Choose at least one missing skill") : skillIds.length ? "Skills go only with the missing skills reason" : null;
/** 23 Dec: a rejection needs a reason, and "missing skills" needs the skills. */
export const ApplicationStatusChangeSchema = z.object({
  status: z.enum(["viewed", "shortlisted", "interview", "hired", "rejected"]),
  reason: z.enum(REJECTION_REASONS).optional(),
  skillIds: rejectionSkillIds,
}).superRefine((b, ctx) => {
  if (b.status === "rejected" && !b.reason) ctx.addIssue({ code: "custom", message: "Choose a reason. The applicant will see it.", path: ["reason"] });
  if (b.status !== "rejected" && b.reason) ctx.addIssue({ code: "custom", message: "A reason goes only with a rejection", path: ["reason"] });
  const p = skillsProblem(b.reason, b.skillIds);
  if (p) ctx.addIssue({ code: "custom", message: p, path: ["skillIds"] });
});
export const BulkRejectSchema = z.object({
  applicationIds: z.array(id).min(1).max(200),
  reason: z.enum(REJECTION_REASONS, { error: "Choose a reason. The applicants will see it." }),
  skillIds: rejectionSkillIds,
}).superRefine((b, ctx) => {
  const p = skillsProblem(b.reason, b.skillIds);
  if (p) ctx.addIssue({ code: "custom", message: p, path: ["skillIds"] });
});

export const JobSearchSchema = z.object({
  locationId: z.coerce.number().int().positive().optional(),
  roleId: z.coerce.number().int().positive().optional(),
  workMode: z.enum(WORK_MODES).optional(),
  employmentType: z.enum(EMPLOYMENT_TYPES).optional(),
  experience: z.coerce.number().int().min(0).max(50).optional(),
  minSalary: z.coerce.number().int().positive().optional(),
  visaSponsorship: z.enum(["true", "false"]).optional(),
  hiringForeigners: z.enum(["true", "false"]).optional(),
  postedWithinDays: z.coerce.number().int().min(1).max(365).optional(),
  companyId: z.string().uuid().optional(),
  // "platform" = only jobs listed by the platform itself; "companies" = only jobs posted by companies.
  listedBy: z.enum(["platform", "companies"]).optional(),
  q: z.string().trim().max(100).optional(),
  sort: z.enum(["newest", "salary"]).default("newest"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});
export const DirectorySearchSchema = z.object({
  q: z.string().trim().max(100).default(""),
  type: z.enum(["people", "companies"]).default("people"),
  roleId: z.coerce.number().int().positive().optional(),
  skillId: z.coerce.number().int().positive().optional(),
  companyId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const FollowSchema = z.object({ targetType: z.enum(["user", "company"]), targetId: id });
export const BlockSchema = z.object({ targetType: z.enum(["user", "company"]), targetId: id, kind: z.enum(["block", "mute"]) });

export const NotificationPrefSchema = z.object({
  prefs: z.array(z.object({ type: z.enum(NOTIFICATION_TYPES), inApp: z.boolean(), email: z.boolean(), push: z.boolean() })),
});

// Job alerts by email (23 Dec, Ritwick): on or off.
export const JobAlertSchema = z.object({ email: z.boolean() });

// Direct messages (17 Dec, Ritwick): only between two people who follow each other.
export const MessageSendSchema = z.object({
  body: z.string().trim().min(1, "Write a message first").max(LIMITS.messageMax, `Keep it under ${LIMITS.messageMax.toLocaleString("en")} characters`),
});
export const MessageListSchema = z.object({ before: z.string().datetime({ offset: true }).optional() });

export const ReportSchema = z.object({
  targetType: z.enum(REPORT_TARGETS),
  targetId: id,
  kind: z.enum(REPORT_KINDS).default("report"),
  reason: z.enum(["harassment", "defamation", "discrimination", "spam", "fake", "impersonation", "other"]),
  details: z.string().trim().max(2000).nullable().optional(),
});
export const ReportResolveSchema = z.object({
  outcome: z.enum(["actioned", "dismissed"]),
  note: z.string().trim().max(1000).nullable().optional(),
  suspendTarget: z.boolean().default(false),
});
export const SuspendSchema = z.object({ suspended: z.boolean(), reason: z.string().trim().min(3).max(500) });
export const TaxonomyKinds = ["roles", "skills", "topics", "locations", "certifications"] as const;
export const TaxonomyItemSchema = z.object({
  name: z.string().trim().min(1).max(120),
  industry: z.enum(INDUSTRIES).nullable().optional(),
  state: z.string().trim().max(120).nullable().optional(),
  issuer: z.string().trim().min(1).max(160).optional(), // certifications
  country: z.string().trim().length(2).toUpperCase().optional(),
  active: z.boolean().default(true),
});

// ---------------------------------------------------------------------------
// Content (Phase 2: POST, CMT, REA, FEED, SRCH-04)
// ---------------------------------------------------------------------------
export const POST_TYPES = ["diary", "achievement", "blog", "team_photo", "reshare"] as const;
export type PostType = (typeof POST_TYPES)[number];

/** POST-01: diaries are plain text with no links. Returns a message when the text looks like it contains a link. */
/** YouTube video links. Only companies can share them (17 Dec); people cannot. */
const YOUTUBE_RE = /(?:https?:\/\/)?(?:www\.|m\.|music\.)?(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^\s#]*&)?v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i;
export function youtubeId(url: string): string | null {
  return YOUTUBE_RE.exec(url)?.[1] ?? null;
}
export function hasYouTubeLink(text: string): boolean {
  return YOUTUBE_RE.test(text) || /\b(youtube\.com|youtu\.be)\b/i.test(text);
}
export const YOUTUBE_PEOPLE_MESSAGE = "Only companies can share YouTube videos";

export function diaryLinkProblem(text: string): string | null {
  const t = text.toLowerCase();
  if (/(https?:\/\/|www\.)/.test(t) || hasYouTubeLink(t)) return "Diaries cannot contain links";
  if (/\b[a-z0-9-]{2,}\.(com|in|io|net|org|co|dev|ai|app|me|ly|xyz|info|biz|gg|tv|link|site)(\/|\b)(?!\.)/.test(t)) return "Diaries cannot contain links";
  return null;
}

export const DiaryCreateSchema = z.object({
  body: z.string().trim().min(1, "Write something first").max(LIMITS.diaryMax, `Keep it under ${LIMITS.diaryMax} characters`),
  topicId: z.number().int().positive({ error: "Choose a topic" }),
  /** 17 Dec: tag your current company, verified colleagues and your followers. */
  taggedUserIds: z.array(id).max(LIMITS.diaryTagsMax, `Tag up to ${LIMITS.diaryTagsMax} people`).default([]),
  taggedCompanyId: id.nullable().optional(),
});
export const DiaryUpdateSchema = DiaryCreateSchema.pick({ body: true, topicId: true }).partial();
/** 17 Dec: reshare someone else's post, with an optional note (plain text, no links, like a diary). */
export const ReshareSchema = z.object({
  body: z.string().trim().max(LIMITS.diaryMax, `Keep it under ${LIMITS.diaryMax} characters`).default(""),
});

/** An https:// link, or an image uploaded here (/api/media/...). */
const httpsUrl = z.string().trim().max(1000).refine((u) => MEDIA_PATH_RE.test(u) || (u.startsWith("https://") && z.string().url().safeParse(u).success), { message: "Use an https:// link or upload an image" });
export const BlogSchema = z.object({
  title: z.string().trim().min(3).max(LIMITS.blogTitleMax),
  body: z.string().trim().min(1).max(LIMITS.blogMax, `Keep it under ${LIMITS.blogMax.toLocaleString("en")} characters`),
  topicId: z.number().int().positive({ error: "Choose a topic" }),
  coverUrl: httpsUrl.nullable().optional(),
  publish: z.boolean().default(false),
});
export const BlogUpdateSchema = BlogSchema.omit({ publish: true }).partial();
export const TeamPhotoSchema = z.object({
  mediaIds: z.array(id).min(1, "Add at least one photo").max(LIMITS.teamPhotosMax, `Up to ${LIMITS.teamPhotosMax} photos`),
  caption: z.string().trim().max(LIMITS.teamPhotoCaptionMax).default(""),
  taggedUserIds: z.array(id).max(LIMITS.teamPhotoTagsMax, `Tag up to ${LIMITS.teamPhotoTagsMax} people`).default([]),
});
export const TeamPhotoUpdateSchema = z.object({ caption: z.string().trim().max(LIMITS.teamPhotoCaptionMax) });
export const AchievementUpdateSchema = z.object({ body: z.string().trim().max(LIMITS.achievementNoteMax) });

export const CommentCreateSchema = z.object({
  body: z.string().trim().min(1, "Write a comment first").max(LIMITS.commentMax),
  parentId: id.nullable().optional(),
  asCompanyId: id.nullable().optional(),
});
export const CommentUpdateSchema = z.object({ body: z.string().trim().min(1).max(LIMITS.commentMax) });

export const FeedQuerySchema = z.object({
  cursor: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  industry: z.enum(INDUSTRIES).optional(),
  topicId: z.coerce.number().int().positive().optional(),
});
export const PostSearchSchema = z.object({
  q: z.string().trim().max(100).default(""),
  topicId: z.coerce.number().int().positive().optional(),
  type: z.enum(POST_TYPES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

// ---------------------------------------------------------------------------
// Courses (17 Dec 2026)
// ---------------------------------------------------------------------------
export const COURSE_LEVELS = ["beginner", "intermediate", "advanced"] as const;
export const CourseSchema = z.object({
  title: z.string().trim().min(3).max(200),
  summary: z.string().trim().max(2000).default(""),
  industry: z.enum(INDUSTRIES),
  level: z.enum(COURSE_LEVELS).default("beginner"),
  priceInr: z.number().int().min(0).max(1_000_000).default(0), // 0 = free
  coverUrl: z.string().trim().max(500).nullable().optional(),
  passMark: z.number().int().min(1).max(100).default(70),
  questionsDrawn: z.number().int().min(1).max(100).default(20),
  timeLimitMin: z.number().int().min(1).max(240).default(30),
  roleIds: z.array(z.number().int().positive()).max(20).default([]),
  skillIds: z.array(z.number().int().positive()).max(20).default([]), // skills taught (23 Dec): suggested when a rejection names one
  certCatalogId: z.number().int().positive().nullable().optional(),
});
export const CourseStatusSchema = z.object({ status: z.enum(["draft", "published", "retired"]) });
export const ChapterSchema = z.object({
  title: z.string().trim().min(1).max(200),
  body: z.string().max(LIMITS.blogMax).default(""),
});
export const ChapterOrderSchema = z.object({ chapterIds: z.array(id).min(1).max(LIMITS.courseChaptersMax) });
export const QuestionSchema = z.object({
  text: z.string().trim().min(3).max(1000),
  options: z.array(z.string().trim().min(1).max(300)).min(2).max(LIMITS.courseQuestionOptionsMax),
  correct: z.array(z.number().int().min(0)).min(1),
  chapterId: id.nullable().optional(),
}).refine((q) => q.correct.every((i) => i < q.options.length), { message: "A correct answer must point to one of the options", path: ["correct"] });
/** Words of a page address: "C++ Developer, Pune" -> "c-developer-pune". */
export const slugify = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/, "");
export const JobPageSchema = z.object({
  role: z.string().trim().min(1).max(80).optional(),
  city: z.string().trim().min(1).max(80).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
}).refine((q) => q.role || q.city, "Choose a role or a city");
export const GoogleListingSchema = z.object({ on: z.boolean() });

export const CourseListSchema = z.object({
  view: z.enum(["suggested", "all", "mine"]).default("all"),
  industry: z.enum(INDUSTRIES).optional(),
  level: z.enum(COURSE_LEVELS).optional(),
  price: z.enum(["free", "paid"]).optional(),
  q: z.string().trim().max(100).optional(),
});
export const ExamSubmitSchema = z.object({
  answers: z.record(z.string(), z.array(z.number().int().min(0).max(10)).max(10)),
});
export const CourseGrantSchema = z.object({ email });
export const BadgeShareSchema = z.object({ note: z.string().trim().max(LIMITS.achievementNoteMax).nullable().optional() });
export const BadgeRevokeSchema = z.object({ reason: z.string().trim().min(3).max(500) });
/** Score bands shown on badges (guess): Pass, Merit at 85%+, Distinction at 95%+. */
export const scoreBand = (score: number) => (score >= 95 ? "Distinction" : score >= 85 ? "Merit" : "Pass");

/** RP6: what a company's reply score is called. */
export type ReplyLevel = "fast" | "usually" | "rarely";
export function replyLevel(rate: number, medianDays: number | null): ReplyLevel {
  if (rate >= 80 && medianDays != null && medianDays <= 7) return "fast";
  return rate >= 50 ? "usually" : "rarely";
}

// ---------------------------------------------------------------------------
// Display labels
// ---------------------------------------------------------------------------
export const LABELS = {
  entryStatus: { pending: "Pending company approval", verified: "Verified", not_verified: "Not verified by company", rejected: "Rejected" },
  exitStatus: {
    none: "",
    requested: "Exit pending company approval",
    verified: "Exit verified",
    not_verified: "Ended, not verified by company",
    rejected: "Exit rejected",
    disputed: "Exit disputed",
  },
  rejectionReason: {
    missing_skills: "Missing skills",
    needs_experience: "Needs more experience",
    overqualified: "Overqualified for this role",
    location_or_visa: "Location or work permit does not fit",
    salary_or_notice: "Salary or notice period does not match",
    interview: "Not selected after interview",
    closer_match: "Other applicants were a closer match",
    role_on_hold: "Role filled or on hold",
  },
  applicationStatus: {
    applied: "Applied",
    viewed: "Viewed",
    shortlisted: "Shortlisted",
    interview: "Interview",
    hired: "Hired",
    rejected: "Rejected",
    withdrawn: "Withdrawn",
    expired: "Expired",
    position_finalized: "Position finalized",
    job_removed: "Job removed",
  },
  replyLevel: { fast: "Replies quickly", usually: "Usually replies", rarely: "Often doesn't reply" },
  workMode: { onsite: "On-site", hybrid: "Hybrid", remote: "Remote" },
  employmentType: { full_time: "Full-time", contract: "Contract", intern: "Intern" },
  companyRole: { owner: "Owner", admin: "Admin", recruiter: "Recruiter", content_editor: "Content editor" },
  industry: {
    it: "IT", marketing: "Marketing", hr: "HR and recruiting", finance: "Finance, banking and insurance", sales: "Sales and business development",
    operations: "Operations and supply chain", consulting: "Consulting", healthcare: "Healthcare and life sciences", education: "Education and training",
    engineering: "Manufacturing and engineering", media: "Media and creative", legal: "Legal and compliance",
    arts: "Music, arts and culture", hospitality: "Hospitality, travel and tourism", retail: "Retail and e-commerce",
    construction: "Construction, architecture and real estate", agriculture: "Agriculture and food", energy: "Energy, utilities and environment",
    transport: "Aviation, shipping and transport", government: "Government, defence and public safety", nonprofit: "Non-profit and social work",
    science: "Science and research", sports: "Sports and fitness", fashion: "Fashion and textiles",
    beauty: "Beauty and wellness", trades: "Skilled trades and home services", telecom: "Telecommunications",
  },
  postType: { diary: "Diary", achievement: "Achievement", blog: "Blog", team_photo: "Team photo", reshare: "Reshare" },
  courseLevel: { beginner: "Beginner", intermediate: "Intermediate", advanced: "Advanced" },
  jobStatus: { draft: "Draft", open: "Open", finalized: "Position finalized", deleted: "Deleted", auto_closed: "Closed" },
} as const;

// ---------------------------------------------------------------------------
// Recommendations between colleagues (17 Dec 2026, Ritwick)
// ---------------------------------------------------------------------------
export const RECOMMENDATION_RELATIONSHIPS = ["managed", "reported_to", "same_team", "different_team", "client_or_partner"] as const;
/** How the writer knows the person, worded from the writer's side ("I managed them"). */
export const RECOMMENDATION_RELATIONSHIP_LABELS: Record<(typeof RECOMMENDATION_RELATIONSHIPS)[number], string> = {
  managed: "managed them directly",
  reported_to: "reported to them",
  same_team: "worked on the same team",
  different_team: "worked with them on a different team",
  client_or_partner: "worked with them on a project",
};
export const RecommendationRequestSchema = z.object({
  userId: id,
  companyId: id.optional(), // where you worked together; defaults to the most recent shared company
  message: z.string().trim().max(LIMITS.recommendationRequestNoteMax).nullable().optional(),
});
export const RecommendationSchema = z.object({
  recipientId: id,
  companyId: id.optional(),
  relationship: z.enum(RECOMMENDATION_RELATIONSHIPS),
  body: z.string().trim().min(LIMITS.recommendationMin, `Write at least ${LIMITS.recommendationMin} characters`).max(LIMITS.recommendationMax),
  requestId: id.optional(),
});
export const RecommendationEditSchema = z.object({
  relationship: z.enum(RECOMMENDATION_RELATIONSHIPS).optional(),
  body: z.string().trim().min(LIMITS.recommendationMin, `Write at least ${LIMITS.recommendationMin} characters`).max(LIMITS.recommendationMax).optional(),
});
export const RecommendationDisplaySchema = z.object({
  highlighted: z.boolean().optional(),
  hidden: z.boolean().optional(),
});

// ---------------------------------------------------------------------------
// Referrals from verified colleagues (23 Dec 2026, Ritwick)
// ---------------------------------------------------------------------------
export const ReferralAskSchema = z.object({
  referrerId: id,
  message: z.string().trim().max(LIMITS.referralNoteMax).nullable().optional(),
});
export const ReferralAnswerSchema = z.object({
  accept: z.boolean(),
  note: z.string().trim().max(LIMITS.referralNoteMax).nullable().optional(),
});
export const ReferralMarkSchema = z.object({ referred: z.boolean() });
