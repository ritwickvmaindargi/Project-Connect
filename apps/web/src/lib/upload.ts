"use client";
import { LIMITS } from "@connect/shared";
import { ApiError } from "./api";

/**
 * Shrinks a photo in the browser before upload (long side 2000 px, JPEG) so uploads stay small on phones
 * and slow networks. The server checks and re-encodes it again, which also removes EXIF data.
 */
async function shrink(file: File): Promise<Blob> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new ApiError(400, "bad_request", "Use a JPG, PNG or WebP image");
  if (file.size > LIMITS.imageMaxBytes) throw new ApiError(400, "bad_request", "Images can be up to 10 MB");
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
    const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 1.5e6) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("encode"))), "image/jpeg", 0.88));
  } catch {
    return file; // older browsers: send as is
  }
}

/** Uploads an image as the raw request body. Returns the API's JSON answer. */
export async function uploadImage<T = any>(path: string, file: File, method: "PUT" | "POST" = "PUT"): Promise<T> {
  const blob = await shrink(file);
  const res = await fetch(`/api${path}`, {
    method,
    credentials: "same-origin",
    headers: { "content-type": blob.type || file.type, "x-connect-csrf": "1" },
    body: blob,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const e = data?.error ?? {};
    throw new ApiError(res.status, e.code ?? "error", e.message ?? (res.status === 413 ? "That image is too large" : `Upload failed (${res.status})`), e.details);
  }
  return data as T;
}
