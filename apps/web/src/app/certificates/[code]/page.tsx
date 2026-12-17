"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { fmtDate } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Alert, Badge, Card, Loading } from "@/components/ui";

/** COU-26: public verification page for a course certificate. */
export default function Certificate() {
  const { code } = useParams<{ code: string }>();
  const { data: c, error } = useApi<any>(`/certificates/${code}`);
  if (error) return <Alert tone="bad">{error.status === 404 ? "No certificate has this ID." : error.message}</Alert>;
  if (!c) return <Loading />;
  const tone = c.status === "active" ? "good" : c.status === "expired" ? "warn" : "bad";
  return (
    <div className="mx-auto max-w-xl">
      <Card>
        <div className="text-center">
          <div className="text-xs font-semibold uppercase tracking-widest text-brand-700">Connect · Certificate check</div>
          <h1 className="mt-3 text-2xl font-semibold"><Link href={`/people/${c.holder.id}`} className="hover:underline">{c.holder.name}</Link></h1>
          <p className="mt-1 text-sm text-muted">passed the final exam of</p>
          <p className="mt-1 text-lg font-semibold"><Link href={`/courses/${c.course.id}`} className="hover:underline">{c.course.title}</Link></p>
          <div className="mt-3 flex justify-center gap-2"><Badge tone={tone}>{c.status === "active" ? "✓ Valid" : c.status === "expired" ? "Expired" : "Revoked"}</Badge><Badge>{c.band}</Badge></div>
          <p className="mt-3 text-sm text-muted">Issued {fmtDate(c.issuedAt)} · {c.status === "expired" ? "expired" : "valid until"} {fmtDate(c.expiresAt)}</p>
          <p className="mt-1 font-mono text-xs text-muted">ID {c.code}</p>
          {c.status !== "revoked" && <a href={`/api/certificates/${c.code}/pdf`} className="mt-4 inline-block rounded-md bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700">Download PDF</a>}
        </div>
      </Card>
    </div>
  );
}
