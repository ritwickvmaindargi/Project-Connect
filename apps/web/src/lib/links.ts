import { slugify } from "@connect/shared";

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The id at the end of a readable address: "growth-manager-swiggy-mumbai-<id>" or just "<id>" (GS4). */
export const idFrom = (param: string) => param.match(UUID)?.[0] ?? param;
const at = (base: string, id: string, ...words: (string | null | undefined)[]) => {
  const slug = slugify(words.filter(Boolean).join(" "));
  return `/${base}/${slug ? slug + "-" : ""}${id}`;
};

export const jobPath = (j: any) => at("jobs", j.id, j.title, j.employerName ?? j.company?.name, j.locations?.[0]?.name);
export const companyPath = (c: { id: string; name: string }) => at("companies", c.id, c.name);
export const coursePath = (c: { id: string; title: string }) => at("courses", c.id, c.title);
export const personPath = (p: { id: string; name: string }) => at("people", p.id, p.name);
export const postPath = (p: { id: string; title?: string | null }) => at("posts", p.id, p.title);
export const jobPagePath = (role?: string | null, city?: string | null) => (role ? `/jobs/roles/${role}${city ? `/${city}` : ""}` : `/jobs/cities/${city}`);
