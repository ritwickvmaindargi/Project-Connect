import { z } from "zod";
import { HttpError } from "./errors.js";

/** Parse input with a zod schema; throws a 400 with field-level issues. */
export function parse<T extends z.ZodType>(schema: T, data: unknown): z.output<T> {
  const r = schema.safeParse(data ?? {});
  if (!r.success) {
    const issues = r.error.issues.map((i) => ({ field: i.path.join("."), message: i.message }));
    throw new HttpError(400, "validation_failed", issues[0]?.message ?? "Invalid input", issues);
  }
  return r.data;
}

const toJson = (s: z.ZodType) => z.toJSONSchema(s, { unrepresentable: "any", io: "input" }) as Record<string, unknown>;

/** Builds a Fastify route schema for OpenAPI docs from zod schemas. Validation is done with `parse`. */
export function doc(o: { tags: string[]; summary: string; body?: z.ZodType; query?: z.ZodType; auth?: boolean }) {
  const s: Record<string, unknown> = { tags: o.tags, summary: o.summary };
  if (o.body) s.body = toJson(o.body);
  if (o.query) s.querystring = toJson(o.query);
  if (o.auth !== false) s.security = [{ session: [] }, { bearer: [] }];
  return s;
}

export const UuidParam = z.object({ id: z.string().uuid() });
export const params = (p: unknown) => parse(UuidParam, p).id;
