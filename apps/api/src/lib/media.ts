import sharp from "sharp";
import { IMAGE_TYPES, MEDIA_PATH_RE } from "@connect/shared";
import type { Db } from "../db/index.js";
import { badRequest } from "./errors.js";

export type MediaPurpose = "avatar" | "logo" | "team_photo" | "blog_image" | "course_image";

/** Served through the web app's /api rewrite, like every other API call (Q1). */
export const mediaUrl = (id: string) => `/api/media/${id}`;
export const mediaIdFromUrl = (url: string | null | undefined) => (url && MEDIA_PATH_RE.test(url) ? url.slice("/api/media/".length) : null);

/** Size per purpose: square crops for pictures and logos, a long-side limit for photos. */
const SHAPES: Record<MediaPurpose, { w: number; h: number; fit: "cover" | "contain" | "inside"; quality: number }> = {
  avatar: { w: 400, h: 400, fit: "cover", quality: 82 },
  logo: { w: 400, h: 400, fit: "inside", quality: 85 },
  team_photo: { w: 1600, h: 1600, fit: "inside", quality: 80 },
  blog_image: { w: 1600, h: 1600, fit: "inside", quality: 80 },
  course_image: { w: 1600, h: 1600, fit: "inside", quality: 80 },
};

/**
 * Checks the upload really is a JPG, PNG or WebP, applies the camera rotation, resizes it and re-encodes
 * it as WebP. Re-encoding drops EXIF and other metadata (POST-03), including GPS location.
 */
export async function processImage(input: Buffer, purpose: MediaPurpose) {
  let meta: Awaited<ReturnType<ReturnType<typeof sharp>["metadata"]>>;
  try {
    meta = await sharp(input, { limitInputPixels: 60e6 }).metadata();
  } catch {
    throw badRequest("That file is not an image we can read. Use JPG, PNG or WebP.");
  }
  if (!["jpeg", "png", "webp"].includes(meta.format ?? "")) throw badRequest("Use a JPG, PNG or WebP image");
  const s = SHAPES[purpose];
  const { data, info } = await sharp(input, { limitInputPixels: 60e6, animated: false })
    .rotate()
    .resize({ width: s.w, height: s.h, fit: s.fit, withoutEnlargement: s.fit !== "cover" })
    .webp({ quality: s.quality })
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, mime: "image/webp" };
}

export async function storeImage(db: Db, input: Buffer, o: { purpose: MediaPurpose; ownerId: string; companyId?: string | null; attached?: boolean }) {
  const img = await processImage(input, o.purpose);
  // The demo has no background worker, so stale unattached uploads are also cleared here (see sweepMedia).
  await db`DELETE FROM media WHERE NOT attached AND created_at < now() - interval '1 day'`;
  const [m] = await db`INSERT INTO media (owner_user_id, company_id, purpose, mime, width, height, bytes, size, attached)
    VALUES (${o.ownerId}, ${o.companyId ?? null}, ${o.purpose}, ${img.mime}, ${img.width}, ${img.height}, ${img.data}, ${img.data.length}, ${o.attached ?? false})
    RETURNING id`;
  return { id: m.id as string, url: mediaUrl(m.id), width: img.width, height: img.height };
}

/** Removes a replaced picture or logo. */
export async function deleteMediaByUrl(db: Db, url: string | null | undefined) {
  const id = mediaIdFromUrl(url);
  if (id) await db`DELETE FROM media WHERE id = ${id}`;
}

export const isImageType = (ct: string | undefined) => !!ct && (IMAGE_TYPES as readonly string[]).includes(ct.split(";")[0].trim().toLowerCase());
