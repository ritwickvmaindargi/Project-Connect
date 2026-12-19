import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { IMAGE_TYPES, LIMITS } from "@connect/shared";
import { requireUser, requireVerified } from "../lib/auth.js";
import { requireCompanyRole } from "../lib/company.js";
import { badRequest, notFound } from "../lib/errors.js";
import { deleteMediaByUrl, isImageType, mediaIdFromUrl, storeImage } from "../lib/media.js";
import { requireCompanyPoster } from "../lib/posts.js";
import { doc, params, parse } from "../lib/validate.js";

const tags = ["media"];
/** Uploads are the raw image bytes with a Content-Type of image/jpeg, image/png or image/webp. */
const upload = { bodyLimit: LIMITS.imageMaxBytes + 1024, config: { rateLimit: { max: 60, timeWindow: "1 hour" } } };

function imageBody(req: FastifyRequest): Buffer {
  if (!isImageType(req.headers["content-type"]) || !Buffer.isBuffer(req.body) || !req.body.length) {
    throw badRequest("Send a JPG, PNG or WebP image");
  }
  return req.body;
}

export default async function mediaRoutes(app: FastifyInstance) {
  const db = app.db;
  for (const t of IMAGE_TYPES) app.addContentTypeParser(t, { parseAs: "buffer", bodyLimit: LIMITS.imageMaxBytes + 1024 }, (_req, body, done) => done(null, body));

  app.get("/media/:id", { schema: doc({ tags, summary: "An uploaded image (public, cached for a year)", auth: false }) }, async (req, reply) => {
    const [m] = await db`SELECT mime, bytes FROM media WHERE id = ${params(req.params)}`;
    if (!m) throw notFound("Image");
    reply.header("content-type", m.mime).header("cache-control", "public, max-age=31536000, immutable").header("x-content-type-options", "nosniff");
    return reply.send(m.bytes);
  });

  // ---- Profile picture (EMP-01) -------------------------------------------------------------
  app.put("/me/avatar", { schema: doc({ tags, summary: "Upload a profile picture (JPG, PNG or WebP, up to 10 MB). Cropped to a square." }), ...upload }, async (req) => {
    const u = requireUser(req);
    const body = imageBody(req);
    const [p] = await db`SELECT avatar_url FROM employee_profiles WHERE user_id = ${u.id}`;
    const img = await storeImage(db, body, { purpose: "avatar", ownerId: u.id, attached: true });
    await db`UPDATE employee_profiles SET avatar_url = ${img.url}, updated_at = now() WHERE user_id = ${u.id}`;
    await deleteMediaByUrl(db, p?.avatar_url);
    return { avatarUrl: img.url };
  });
  app.delete("/me/avatar", { schema: doc({ tags, summary: "Remove my profile picture" }) }, async (req) => {
    const u = requireUser(req);
    const [p] = await db`SELECT avatar_url FROM employee_profiles WHERE user_id = ${u.id}`;
    await db`UPDATE employee_profiles SET avatar_url = NULL, updated_at = now() WHERE user_id = ${u.id}`;
    await deleteMediaByUrl(db, p?.avatar_url);
    return { ok: true };
  });

  // ---- Company logo (COM-01) -----------------------------------------------------------------
  app.put("/companies/:id/logo", { schema: doc({ tags, summary: "Upload the company logo (Admin+)" }), ...upload }, async (req) => {
    const u = requireVerified(req);
    const companyId = params(req.params);
    const { company } = await requireCompanyRole(db, u, companyId, "admin");
    const img = await storeImage(db, imageBody(req), { purpose: "logo", ownerId: u.id, companyId, attached: true });
    await db`UPDATE companies SET logo_url = ${img.url} WHERE id = ${companyId}`;
    await deleteMediaByUrl(db, company.logo_url);
    return { logoUrl: img.url };
  });
  app.delete("/companies/:id/logo", { schema: doc({ tags, summary: "Remove the company logo (Admin+)" }) }, async (req) => {
    const u = requireVerified(req);
    const companyId = params(req.params);
    const { company } = await requireCompanyRole(db, u, companyId, "admin");
    await db`UPDATE companies SET logo_url = NULL WHERE id = ${companyId}`;
    await deleteMediaByUrl(db, company.logo_url);
    return { ok: true };
  });

  // ---- Photos for team photo posts and blogs (POST-03, POST-04) ---------------------------------
  app.post("/companies/:id/media", {
    schema: doc({ tags, summary: "Upload a photo for a team photo post or a blog (Owner, Admin, Content Editor). Attach it within a day or it is removed." }),
    ...upload,
  }, async (req, reply) => {
    const u = requireVerified(req);
    const companyId = params(req.params);
    const { purpose } = parse(z.object({ purpose: z.enum(["team_photo", "blog_image"]).default("team_photo") }), req.query);
    // Blog drafts are allowed before verification (P2), so their images are too.
    await requireCompanyPoster(db, u, companyId, { allowUnverified: purpose === "blog_image" });
    const img = await storeImage(db, imageBody(req), { purpose, ownerId: u.id, companyId });
    reply.code(201);
    return img;
  });
}

/** Marks blog images (cover and inline) as in use so the cleanup sweep keeps them. */
export async function attachBlogImages(db: any, companyId: string, coverUrl: string | null | undefined, body: string | null | undefined) {
  const urls = [coverUrl, ...[...(body ?? "").matchAll(/\/api\/media\/([0-9a-f-]{36})/g)].map((m) => `/api/media/${m[1]}`)];
  const ids = urls.map(mediaIdFromUrl).filter(Boolean) as string[];
  if (ids.length) await db`UPDATE media SET attached = true WHERE id = ANY(${ids}::uuid[]) AND company_id = ${companyId}`;
}
