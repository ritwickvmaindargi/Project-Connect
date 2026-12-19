"use client";
import Link from "next/link";
import { useState } from "react";
import { LIMITS, RECOMMENDATION_RELATIONSHIPS, RECOMMENDATION_RELATIONSHIP_LABELS } from "@connect/shared";
import { api, fmtDate } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import { Avatar, Badge, Button, ErrorText, Select, TextArea } from "@/components/ui";

export interface Company { id: string; name: string }

const relationshipOptions = RECOMMENDATION_RELATIONSHIPS.map((r) => ({ value: r, label: `I ${RECOMMENDATION_RELATIONSHIP_LABELS[r]}` }));

/** One recommendation, quoted, with who wrote it and where they worked together. */
export function RecommendationItem({ rec, person, actions, compact }: { rec: any; person?: "author" | "recipient"; actions?: React.ReactNode; compact?: boolean }) {
  const who = person === "recipient" ? rec.recipient : rec.author;
  return (
    <article className="py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <Link href={`/people/${who.id}`} className="flex items-start gap-3">
          <Avatar src={who.avatarUrl} name={who.name} size={40} />
          <span>
            <span className="block font-medium">{who.name}</span>
            {who.headline && <span className="block text-xs text-muted">{who.headline}</span>}
            <span className="block text-xs text-muted">
              {person === "recipient" ? `You ${rec.relationshipText}` : `${who.name.split(" ")[0]} ${rec.relationshipText}`} at {rec.company.name} · {fmtDate(rec.createdAt)}
            </span>
          </span>
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {rec.highlighted && <Badge tone="warn">★ Highlighted</Badge>}
          {rec.hidden && <Badge>Hidden from profile</Badge>}
          {actions}
        </div>
      </div>
      <p className={`mt-2 whitespace-pre-line text-sm ${compact ? "line-clamp-4" : ""}`}>{rec.body}</p>
    </article>
  );
}

/** Write (or edit) a recommendation for a colleague. */
export function WriteRecommendation({ recipientId, name, companies, requestId, existing, onDone, onCancel }: {
  recipientId: string; name: string; companies: Company[]; requestId?: string | null; existing?: any; onDone: () => void; onCancel?: () => void;
}) {
  const [f, setF] = useState({ companyId: existing?.company.id ?? companies[0]?.id ?? "", relationship: existing?.relationship ?? "", body: existing?.body ?? "" });
  const { busy, error, run } = useAction();
  const fe = error?.fields ?? {};
  const first = name.split(" ")[0];
  const save = () => run(async () => {
    if (existing) await api(`/recommendations/${existing.id}`, { method: "PATCH", body: { relationship: f.relationship, body: f.body } });
    else await api("/recommendations", { body: { recipientId, companyId: f.companyId || undefined, relationship: f.relationship, body: f.body, requestId: requestId ?? undefined } });
    onDone();
  });
  return (
    <div className="space-y-3 rounded-md border border-line bg-canvas p-4">
      <p className="text-sm font-medium">{existing ? `Edit your recommendation for ${name}` : `Recommend ${name}`}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {!existing && companies.length > 1 && (
          <Select label="Where you worked together" value={f.companyId} onChange={(e) => setF({ ...f, companyId: e.target.value })} options={companies.map((c) => ({ value: c.id, label: c.name }))} error={fe.companyId} />
        )}
        <Select label={`How you know ${first}`} value={f.relationship} placeholder="Choose…" onChange={(e) => setF({ ...f, relationship: e.target.value })} options={relationshipOptions} error={fe.relationship} />
      </div>
      {!existing && companies.length === 1 && <p className="text-xs text-muted">You worked together at {companies[0].name}.</p>}
      <TextArea label="Your recommendation" rows={6} value={f.body} maxLength={LIMITS.recommendationMax} onChange={(e) => setF({ ...f, body: e.target.value })} error={fe.body}
        placeholder={`What was ${first} great at? A project you did together, how they work with people…`}
        hint={`At least ${LIMITS.recommendationMin} characters (${f.body.trim().length}/${LIMITS.recommendationMax}). ${first} decides whether to show it on their profile.`} />
      <ErrorText error={error && !Object.keys(fe).length ? error : null} />
      <div className="flex gap-2">
        <Button size="sm" busy={busy} onClick={save} disabled={!f.relationship || f.body.trim().length < LIMITS.recommendationMin}>{existing ? "Save changes" : "Send recommendation"}</Button>
        {onCancel && <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>}
      </div>
    </div>
  );
}

/** Ask a colleague for a recommendation, with an optional note. */
export function AskRecommendation({ userId, name, companies, onDone, onCancel }: { userId: string; name: string; companies: Company[]; onDone: () => void; onCancel?: () => void }) {
  const [companyId, setCompanyId] = useState(companies[0]?.id ?? "");
  const [message, setMessage] = useState("");
  const { busy, error, run } = useAction();
  return (
    <div className="space-y-3 rounded-md border border-line bg-canvas p-4">
      <p className="text-sm font-medium">Ask {name} for a recommendation</p>
      {companies.length > 1
        ? <Select label="For your time at" value={companyId} onChange={(e) => setCompanyId(e.target.value)} options={companies.map((c) => ({ value: c.id, label: c.name }))} />
        : companies[0] && <p className="text-xs text-muted">For your time together at {companies[0].name}.</p>}
      <TextArea label="Note (optional)" rows={3} value={message} maxLength={LIMITS.recommendationRequestNoteMax} onChange={(e) => setMessage(e.target.value)}
        placeholder="e.g. Could you mention the data migration we led together?" />
      <ErrorText error={error} />
      <div className="flex gap-2">
        <Button size="sm" busy={busy} onClick={() => run(async () => { await api("/recommendations/requests", { body: { userId, companyId: companyId || undefined, message: message.trim() || null } }); onDone(); })}>Send request</Button>
        {onCancel && <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>}
      </div>
    </div>
  );
}
