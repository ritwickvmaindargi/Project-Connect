const env = process.env;

export const config = {
  env: env.NODE_ENV ?? "development",
  port: Number(env.PORT ?? 4000),
  databaseUrl: env.DATABASE_URL ?? "postgres://connect:connect@localhost:5432/connect",
  redisUrl: env.REDIS_URL ?? "", // empty = in-memory rate limits, no scheduled worker
  webOrigin: env.WEB_ORIGIN ?? "http://localhost:3000",
  cookieSecure: env.COOKIE_SECURE === "true",
  googleClientId: env.GOOGLE_CLIENT_ID ?? "",
  smtpUrl: env.SMTP_URL ?? "",
  mailFrom: env.MAIL_FROM ?? "Cohort <no-reply@procohort.com>",
  // Name shown on jobs the platform lists itself ("Listed by Cohort").
  platformName: env.PLATFORM_NAME ?? "Cohort",
  salaryMaxRatio: Number(env.SALARY_MAX_RATIO ?? 2),
  sessionDays: 30,
  lockout: { maxFailures: 5, minutes: 15 },
  termsVersion: "2026-12-draft",
};
