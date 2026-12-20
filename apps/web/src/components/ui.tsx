"use client";
import Link from "next/link";
import { useId, useState } from "react";
import type { ApiError } from "@/lib/api";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" | "ghost"; size?: "sm" | "md"; busy?: boolean };
export function Button({ variant = "primary", size = "md", busy, className, children, disabled, ...p }: BtnProps) {
  const styles = {
    primary: "bg-brand-600 text-white shadow-sm hover:bg-brand-700 disabled:bg-brand-600/50",
    secondary: "bg-white text-brand-700 border border-brand-200 hover:bg-brand-50 disabled:opacity-50",
    danger: "bg-white text-red-700 border border-red-200 hover:bg-red-50 disabled:opacity-50",
    ghost: "text-brand-700 hover:bg-brand-50 disabled:opacity-50",
  }[variant];
  return (
    <button {...p} disabled={disabled || busy} className={cx("inline-flex items-center justify-center gap-1 rounded-md font-medium transition-colors", size === "sm" ? "px-2.5 py-1 text-sm" : "px-4 py-2 text-sm", styles, className)}>
      {busy ? "Working…" : children}
    </button>
  );
}

export function ButtonLink({ href, children, variant = "primary" }: { href: string; children: React.ReactNode; variant?: "primary" | "secondary" }) {
  return (
    <Link href={href} className={cx("inline-flex items-center rounded-md px-4 py-2 text-sm font-medium", variant === "primary" ? "bg-brand-600 text-white shadow-sm hover:bg-brand-700" : "border border-brand-200 bg-white text-brand-700 hover:bg-brand-50")}>
      {children}
    </Link>
  );
}

const inputCls = "w-full rounded-md border border-line bg-white px-3 py-2 text-sm placeholder:text-muted/70 focus:border-brand-600 focus:outline-none";

export function Field({ label, error, hint, children, id }: { label: string; error?: string; hint?: string; children: (id: string) => React.ReactNode; id?: string }) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <div className="space-y-1">
      <label htmlFor={fid} className="block text-sm font-medium">{label}</label>
      {children(fid)}
      {hint && !error && <p className="text-xs text-muted">{hint}</p>}
      {error && <p className="text-xs text-red-700" role="alert">{error}</p>}
    </div>
  );
}

export function TextInput({ label, error, hint, ...p }: React.InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string; hint?: string }) {
  return <Field label={label} error={error} hint={hint}>{(id) => <input id={id} {...p} aria-invalid={!!error} className={inputCls} />}</Field>;
}
export function TextArea({ label, error, hint, ...p }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; error?: string; hint?: string }) {
  return <Field label={label} error={error} hint={hint}>{(id) => <textarea id={id} {...p} aria-invalid={!!error} className={cx(inputCls, "min-h-24")} />}</Field>;
}
export function Select({ label, error, hint, options, placeholder, ...p }: React.SelectHTMLAttributes<HTMLSelectElement> & { label: string; error?: string; hint?: string; options: { value: string | number; label: string }[]; placeholder?: string }) {
  return (
    <Field label={label} error={error} hint={hint}>
      {(id) => (
        <select id={id} {...p} aria-invalid={!!error} className={inputCls}>
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      )}
    </Field>
  );
}
/** Yes / No / unset selector for the nullable booleans used by jobs and policies. */
export function YesNo({ label, value, onChange, error, allowUnset = true }: { label: string; value: boolean | null; onChange: (v: boolean | null) => void; error?: string; allowUnset?: boolean }) {
  return (
    <Select label={label} error={error} value={value == null ? "" : value ? "yes" : "no"} onChange={(e) => onChange(e.target.value === "" ? null : e.target.value === "yes")}
      placeholder={allowUnset ? "Choose…" : undefined} options={[{ value: "yes", label: "Yes" }, { value: "no", label: "No" }]} />
  );
}
export function Checkbox({ label, ...p }: React.InputHTMLAttributes<HTMLInputElement> & { label: React.ReactNode }) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" {...p} className="mt-0.5 h-4 w-4 rounded border-line" />
      <span>{label}</span>
    </label>
  );
}

/** Searchable multi-select used for skills, preferred roles and locations. */
export function MultiPick({ label, items, value, onChange, max, hint }: { label: string; items: { id: number; name: string }[]; value: number[]; onChange: (v: number[]) => void; max?: number; hint?: string }) {
  const [q, setQ] = useState("");
  const id = useId();
  const chosen = items.filter((i) => value.includes(i.id));
  const options = items.filter((i) => !value.includes(i.id) && i.name.toLowerCase().includes(q.toLowerCase())).slice(0, 8);
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium">{label}</label>
      <div className="flex flex-wrap gap-1">
        {chosen.map((c) => (
          <button type="button" key={c.id} onClick={() => onChange(value.filter((v) => v !== c.id))} className="rounded-full bg-brand-50 px-2 py-0.5 text-xs text-brand-700 hover:bg-brand-100" aria-label={`Remove ${c.name}`}>
            {c.name} ×
          </button>
        ))}
      </div>
      <input id={id} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type to search…" className={inputCls} disabled={max != null && value.length >= max} />
      {q && (
        <ul className="rounded-md border border-line bg-white text-sm">
          {options.map((o) => (
            <li key={o.id}>
              <button type="button" className="w-full px-3 py-1.5 text-left hover:bg-canvas" onClick={() => { onChange([...value, o.id]); setQ(""); }}>{o.name}</button>
            </li>
          ))}
          {!options.length && <li className="px-3 py-1.5 text-muted">No matches</li>}
        </ul>
      )}
      {hint && <p className="text-xs text-muted">{hint}{max ? ` (${value.length}/${max})` : ""}</p>}
    </div>
  );
}

export function Card({ children, className, title, actions }: { children: React.ReactNode; className?: string; title?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <section className={cx("rounded-lg border border-line bg-white p-5 shadow-sm", className)}>
      {(title || actions) && (
        <div className="mb-3 flex items-center justify-between gap-2">
          {title && <h2 className="flex items-center gap-2 text-base font-semibold"><span aria-hidden className="h-4 w-1 rounded-full bg-accent-600" />{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

type Tone = "neutral" | "good" | "warn" | "bad" | "info";
export function Badge({ children, tone = "neutral" }: { children: React.ReactNode; tone?: Tone }) {
  const t = { neutral: "bg-canvas text-muted ring-1 ring-inset ring-line", good: "bg-green-50 text-green-800", warn: "bg-amber-50 text-amber-800", bad: "bg-red-50 text-red-800", info: "bg-brand-50 text-brand-700" }[tone];
  return <span className={cx("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium", t)}>{children}</span>;
}
/** Jobs the platform lists for another employer (20 Dec). */
export const ListedByBadge = ({ name }: { name: string }) => (
  <span className="inline-flex items-center gap-1 rounded-full bg-accent-100 px-2 py-0.5 text-xs font-semibold text-accent-700 ring-1 ring-inset ring-accent-600/30">★ Listed by {name}</span>
);
export const VerifiedBadge = ({ verified }: { verified: boolean }) => (verified ? <Badge tone="good">✓ Verified</Badge> : <Badge>Unverified</Badge>);

export function Alert({ children, tone = "info" }: { children: React.ReactNode; tone?: "info" | "bad" | "warn" | "good" }) {
  const t = { info: "border-brand-100 bg-brand-50 text-brand-700", bad: "border-red-200 bg-red-50 text-red-800", warn: "border-amber-200 bg-amber-50 text-amber-900", good: "border-green-200 bg-green-50 text-green-800" }[tone];
  return <div role={tone === "bad" ? "alert" : "status"} className={cx("rounded-md border px-3 py-2 text-sm", t)}>{children}</div>;
}
export function ErrorText({ error }: { error: ApiError | null }) {
  if (!error) return null;
  const list = Array.isArray(error.details) && error.details.length > 1 ? error.details : null;
  return (
    <Alert tone="bad">
      {error.message}
      {list && <ul className="mt-1 list-disc pl-5">{list.map((d: any, i: number) => <li key={i}>{d.message}</li>)}</ul>}
    </Alert>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold text-brand-800">{title}</h1>
        {subtitle && <div className="mt-1 text-sm text-muted">{subtitle}</div>}
      </div>
      {actions && <div className="flex gap-2">{actions}</div>}
    </div>
  );
}

export function Tabs({ tabs, value, onChange }: { tabs: { id: string; label: React.ReactNode }[]; value: string; onChange: (id: string) => void }) {
  return (
    <div role="tablist" className="mb-4 flex flex-wrap gap-1 border-b border-line">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}
          className={cx("-mb-px border-b-2 px-3 py-2 text-sm", value === t.id ? "border-brand-600 font-medium text-brand-700" : "border-transparent text-muted hover:text-ink")}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** Round profile picture or company logo, with initials when there is none. */
export function Avatar({ src, name, size = 40, square }: { src?: string | null; name: string; size?: number; square?: boolean }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
  const shape = square ? "rounded-md" : "rounded-full";
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" width={size} height={size} className={cx("shrink-0 bg-canvas object-cover", shape, square && "border border-line bg-white object-contain")} style={{ width: size, height: size }} />
  ) : (
    <span aria-hidden className={cx("grid shrink-0 place-items-center bg-brand-100 font-semibold text-brand-700", shape)} style={{ width: size, height: size, fontSize: Math.max(10, size * 0.38) }}>{initials}</span>
  );
}

/** A button that opens a file picker for one image (JPG, PNG or WebP). */
export function ImagePickButton({ children, onPick, busy, variant = "secondary", multiple }: { children: React.ReactNode; onPick: (files: File[]) => void; busy?: boolean; variant?: "primary" | "secondary" | "ghost"; multiple?: boolean }) {
  const id = useId();
  const styles = { primary: "bg-brand-600 text-white hover:bg-brand-700", secondary: "border border-brand-200 bg-white text-brand-700 hover:bg-brand-50", ghost: "text-brand-700 hover:bg-brand-50" }[variant];
  return (
    <label htmlFor={id} className={cx("inline-flex cursor-pointer items-center rounded-md px-2.5 py-1 text-sm font-medium", styles, busy && "pointer-events-none opacity-50")}>
      {busy ? "Uploading…" : children}
      <input id={id} type="file" accept="image/jpeg,image/png,image/webp" multiple={multiple} className="sr-only"
        onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; if (f.length) onPick(f); }} />
    </label>
  );
}

export const Empty = ({ children }: { children: React.ReactNode }) => <p className="py-6 text-center text-sm text-muted">{children}</p>;
export const Loading = () => <p className="py-6 text-center text-sm text-muted" aria-live="polite">Loading…</p>;
export { cx };
