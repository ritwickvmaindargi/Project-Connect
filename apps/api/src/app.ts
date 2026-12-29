import Fastify, { type FastifyError } from "fastify";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import { Redis } from "ioredis";
import { config } from "./config.js";
import type { Sql } from "./db/index.js";
import { isStaff, resolveUser, staffMayCall } from "./lib/auth.js";
import { HttpError } from "./lib/errors.js";
import authRoutes from "./modules/auth.js";
import profileRoutes from "./modules/profile.js";
import companyRoutes from "./modules/companies.js";
import employmentRoutes from "./modules/employment.js";
import jobRoutes from "./modules/jobs.js";
import applicationRoutes from "./modules/applications.js";
import socialRoutes from "./modules/social.js";
import notificationRoutes from "./modules/notifications.js";
import adminRoutes from "./modules/admin.js";
import platformJobRoutes from "./modules/platform-jobs.js";
import postRoutes from "./modules/posts.js";
import mediaRoutes from "./modules/media.js";
import discoveryRoutes from "./modules/discovery.js";
import courseRoutes from "./modules/courses.js";
import courseAdminRoutes from "./modules/courses-admin.js";
import recommendationRoutes from "./modules/recommendations.js";
import messageRoutes from "./modules/messages.js";
import talentRoutes from "./modules/talent.js";
import inviteFriendRoutes from "./modules/invite-friends.js";
import jobSourceRoutes from "./modules/job-sources.js";
import type { FetchJson } from "./lib/job-import.js";
import jobAlertRoutes from "./modules/job-alerts.js";
import profileViewRoutes from "./modules/profile-views.js";
import referralRoutes from "./modules/referrals.js";
import seoRoutes from "./modules/seo.js";
import outsideEmploymentRoutes from "./modules/outside-employment.js";

declare module "fastify" {
  interface FastifyInstance {
    db: Sql;
    /** Reads career boards for the job import; tests pass a stand-in so no network is used. */
    jobBoardFetch?: FetchJson;
  }
}

export interface AppOptions {
  db: Sql;
  logger?: boolean;
  rateLimit?: boolean;
  jobBoardFetch?: FetchJson;
}

export async function buildApp(opts: AppOptions) {
  const app = Fastify({
    logger: opts.logger === false ? false : { level: config.env === "production" ? "info" : "warn" }, // structured JSON logs
    trustProxy: true,
    bodyLimit: 256 * 1024,
  });
  app.decorate("db", opts.db);
  if (opts.jobBoardFetch) app.decorate("jobBoardFetch", opts.jobBoardFetch);
  app.decorateRequest("user", null);

  // Validation is done with zod in handlers (lib/validate.ts); route schemas only feed the OpenAPI document.
  app.setValidatorCompiler(() => (data) => ({ value: data }));

  await app.register(cookie);
  await app.register(cors, { origin: [config.webOrigin], credentials: true });
  if (opts.rateLimit !== false) {
    await app.register(rateLimit, {
      max: 300,
      timeWindow: "1 minute",
      ...(config.redisUrl ? { redis: new Redis(config.redisUrl, { maxRetriesPerRequest: 1, lazyConnect: false }) } : {}),
    });
  }
  await app.register(swagger, {
    openapi: {
      info: { title: "Cohort API", version: "0.1.0", description: "Professional network and hiring platform. Phases 0 to 3, and Courses." },
      components: {
        securitySchemes: {
          session: { type: "apiKey", in: "cookie", name: "sid" },
          bearer: { type: "http", scheme: "bearer" },
        },
      },
    },
  });
  await app.register(swaggerUi, { routePrefix: "/docs" });

  app.addHook("onRequest", async (req) => {
    const { user, viaCookie } = await resolveUser(opts.db, req);
    req.user = user;
    // CSRF: cookie-authenticated writes must carry a custom header, which a cross-site form cannot send.
    if (viaCookie && !["GET", "HEAD", "OPTIONS"].includes(req.method) && req.headers["x-connect-csrf"] !== "1") {
      throw new HttpError(403, "csrf", "Missing CSRF header");
    }
    // Admin and moderator accounts are console-only: they run the platform and do not take part in it.
    const route = req.routeOptions?.url;
    if (isStaff(user) && route && !staffMayCall(req.method, route)) {
      throw new HttpError(403, "staff_account", "Admin accounts are for running the platform, so they cannot post, follow, apply or keep a profile.");
    }
  });

  app.setErrorHandler((err: FastifyError | HttpError, req, reply) => {
    if (err instanceof HttpError) {
      return reply.code(err.status).send({ error: { code: err.code, message: err.message, details: err.details } });
    }
    if ((err as FastifyError).statusCode === 429) {
      return reply.code(429).send({ error: { code: "rate_limited", message: "Too many requests. Please slow down." } });
    }
    if ((err as FastifyError).statusCode && (err as FastifyError).statusCode! < 500) {
      return reply.code((err as FastifyError).statusCode!).send({ error: { code: "bad_request", message: err.message } });
    }
    req.log.error(err);
    return reply.code(500).send({ error: { code: "internal", message: "Something went wrong" } });
  });

  // Keep-alive and Render health check: never touches the database, so pings every few minutes
  // keep the API awake without keeping Neon's free compute awake around the clock.
  app.get("/ping", { schema: { hide: true } }, async () => ({ ok: true }));

  // Full check including the database, for a person looking into an outage.
  app.get("/health", { schema: { hide: true } }, async () => {
    await opts.db`SELECT 1`;
    return { ok: true };
  });

  for (const r of [authRoutes, profileRoutes, companyRoutes, employmentRoutes, jobRoutes, applicationRoutes, socialRoutes, notificationRoutes, adminRoutes, postRoutes, mediaRoutes, discoveryRoutes, courseRoutes, courseAdminRoutes, messageRoutes, recommendationRoutes, talentRoutes, platformJobRoutes, inviteFriendRoutes, jobSourceRoutes, outsideEmploymentRoutes, jobAlertRoutes, referralRoutes, profileViewRoutes, seoRoutes]) {
    await app.register(r);
  }
  return app;
}
