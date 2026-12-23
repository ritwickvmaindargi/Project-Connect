const env = process.env;

export const config = {
  env: env.NODE_ENV ?? "development",
  port: Number(env.PORT ?? 4000),
  databaseUrl: env.DATABASE_URL ?? "postgres://connect:connect@localhost:5432/connect",
  redisUrl: env.REDIS_URL ?? "", // empty = in-memory rate limits, no scheduled worker
  webOrigin: env.WEB_ORIGIN ?? "http://localhost:3000",
  cookieSecure: env.COOKIE_SECURE === "true",
  googleClientId: env.GOOGLE_CLIENT_ID ?? "",
  // Continue with Google on the website needs the client secret too. Redirect URL: <WEB_ORIGIN>/api/auth/google/callback
  googleClientSecret: env.GOOGLE_CLIENT_SECRET ?? "",
  // Sign in with LinkedIn (OpenID Connect). Both empty = the LinkedIn button is hidden. Redirect URL to register
  // in the LinkedIn app: <WEB_ORIGIN>/api/auth/linkedin/callback
  linkedinClientId: env.LINKEDIN_CLIENT_ID ?? "",
  linkedinClientSecret: env.LINKEDIN_CLIENT_SECRET ?? "",
  smtpUrl: env.SMTP_URL ?? "",
  // Resend (https://resend.com) API key. Preferred over SMTP_URL; needed on Render's free plan, which blocks SMTP.
  resendApiKey: env.RESEND_API_KEY ?? "",
  mailFrom: env.MAIL_FROM ?? "Cohort <no-reply@procohort.com>",
  // Name shown on jobs the platform lists itself ("Listed by Cohort").
  platformName: env.PLATFORM_NAME ?? "Cohort",
  // The live site's first Platform Admin (console-only account), created on API start if missing (DECISIONS LV5).
  // Ritwick chose his own address (21 Dec), so it is console-only. Empty = create none.
  platformAdminEmail: env.PLATFORM_ADMIN_EMAIL ?? "thatritwick@gmail.com",
  // Where new reports are emailed for review (DECISIONS RE1). Set to empty to send none.
  reportsEmail: env.REPORTS_EMAIL ?? "thatritwick@gmail.com",
  // Most emails the timed tasks (expiry warnings, reminders, auto-closed jobs) send in 24 hours (DECISIONS TT3). The rest
  // wait for the next day, which leaves room for sign-up links and password resets on Resend's free 100 a day.
  timedEmailsDailyMax: Number(env.TIMED_EMAILS_DAILY_MAX ?? 25),
  // Most job alert emails sent in one day (DECISIONS JA5). Resend's free plan allows 100 emails a day in all, and
  // sign-up links and password resets need the rest. 0 stops alert emails.
  jobAlertsDailyMax: Number(env.JOB_ALERTS_DAILY_MAX ?? 50),
  salaryMaxRatio: Number(env.SALARY_MAX_RATIO ?? 2),
  sessionDays: 30,
  lockout: { maxFailures: 5, minutes: 15 },
  termsVersion: "2026-12-draft",
};
