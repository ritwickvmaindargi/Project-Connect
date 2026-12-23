import { request } from "./request";

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: any) {
    super(message);
  }
  /** Field-level messages keyed by field name, for forms. */
  get fields(): Record<string, string> {
    const out: Record<string, string> = {};
    if (Array.isArray(this.details)) for (const d of this.details) if (d.field && !out[d.field]) out[d.field] = d.message;
    return out;
  }
}

/** Calls the API. `repeatable` marks a write that is harmless to send twice (see lib/request.ts). */
export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; repeatable?: boolean } = {}): Promise<T> {
  const method = opts.method ?? (opts.body !== undefined ? "POST" : "GET");
  const { ok, status, data } = await request(path, {
    method,
    headers: {
      ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
      ...(method !== "GET" ? { "x-connect-csrf": "1" } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  }, opts.repeatable);
  if (!ok) {
    const e = data?.error ?? {};
    throw new ApiError(status, e.code ?? "error", e.message ?? `Request failed (${status})`, e.details);
  }
  return data as T;
}

export const qs = (o: Record<string, unknown>) =>
  new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => [k, String(v)])).toString();

export const fmtDate = (d?: string | null) => (d ? new Date(d.length === 10 ? d + "T00:00:00" : d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");

export function fmtMoney(n: number | null, currency = "INR") {
  if (n == null) return "";
  if (currency === "INR") {
    if (n >= 1e7) return `₹${(n / 1e7).toFixed(n % 1e7 ? 1 : 0)} Cr`;
    if (n >= 1e5) return `₹${(n / 1e5).toFixed(n % 1e5 ? 1 : 0)} L`;
    return `₹${n.toLocaleString("en-IN")}`;
  }
  return new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: 0 }).format(n);
}
export const salaryText = (s: { min: number | null; max: number | null; currency: string; period: string }) =>
  s.min == null ? "Salary not set" : `${fmtMoney(s.min, s.currency)} – ${fmtMoney(s.max, s.currency)} per ${s.period}`;

/** A same-site path from a ?next= parameter, or null (never an absolute or protocol-relative URL). */
export function safeNext(): string | null {
  if (typeof window === "undefined") return null;
  const n = new URLSearchParams(window.location.search).get("next");
  return n && n.startsWith("/") && !n.startsWith("//") && !n.startsWith("/\\") ? n : null;
}
