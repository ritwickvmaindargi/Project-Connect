"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import { LIMITS, diaryLinkProblem } from "@connect/shared";
import { api, fmtDate, salaryText } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { useTaxonomy } from "@/lib/taxonomy";
import { Badge, Button, Card, ErrorText, Select, TextArea, VerifiedBadge, cx } from "./ui";
import { label } from "./status";
import { ReportButton } from "./ReportButton";

export function timeAgo(d: string) {
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d`;
  return fmtDate(d);
}

/** Blog bodies are Markdown (P1). Raw HTML is never rendered; links and images must be http(s). */
export function Markdown({ text }: { text: string }) {
  return (
    <div className="prose-connect">
      <ReactMarkdown
        skipHtml
        urlTransform={(url) => (/^https?:\/\//i.test(url) || url.startsWith("/") ? defaultUrlTransform(url) : "")}
        components={{
          a: ({ href, children }) => <a href={href} rel="noopener nofollow ugc" target="_blank">{children}</a>,
          // eslint-disable-next-line @next/next/no-img-element
          img: ({ src, alt }) => (typeof src === "string" && src.startsWith("https://") ? <img src={src} alt={alt ?? ""} loading="lazy" /> : null),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

function AuthorLine({ post }: { post: any }) {
  const a = post.author;
  const href = a.type === "company" ? `/companies/${a.id}` : `/people/${a.id}`;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
      <Link href={href} className="font-medium hover:underline">{a.name}</Link>
      {a.type === "company" && <VerifiedBadge verified={a.verified} />}
      {a.type === "user" && a.isFresher && <Badge tone="info">Fresher</Badge>}
      {a.headline && <span className="truncate text-muted">· {a.headline}</span>}
      <span className="text-muted">· <Link href={`/posts/${post.id}`} className="hover:underline" title={post.publishedAt ? new Date(post.publishedAt).toLocaleString("en-IN") : ""}>{post.publishedAt ? timeAgo(post.publishedAt) : "Draft"}</Link></span>
      {post.editedAt && <span className="text-muted">· Edited</span>}
    </div>
  );
}

export function LikeButton({ targetType, targetId, liked, count }: { targetType: "post" | "comment"; targetId: string; liked: boolean; count: number }) {
  const { me } = useSession();
  const [s, setS] = useState({ liked, count });
  const { busy, run } = useAction();
  const toggle = () => run(async () => {
    const r = await api<{ liked: boolean; likeCount: number }>(`/likes/${targetType}/${targetId}`, { method: s.liked ? "DELETE" : "PUT" });
    setS({ liked: r.liked, count: r.likeCount });
  });
  return (
    <button type="button" disabled={!me || busy} onClick={toggle} aria-pressed={s.liked}
      className={cx("inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm hover:bg-canvas disabled:cursor-default", s.liked ? "font-medium text-brand-700" : "text-muted")}>
      <span aria-hidden>{s.liked ? "♥" : "♡"}</span> Like{s.count > 0 && <span>· {s.count}</span>}
    </button>
  );
}

function AchievementBlock({ a }: { a: any }) {
  return (
    <div className="mt-2 rounded-md border border-line bg-canvas p-3 text-sm">
      <div className="text-xs font-medium uppercase tracking-wide text-muted">{a.kind === "education" ? "Education" : "Certification"} · Self-declared</div>
      {a.kind === "education"
        ? <div className="mt-1"><b>{a.degree}</b>{a.field && `, ${a.field}`} · {a.institution} · {a.startYear}–{a.endYear ?? "present"}</div>
        : <div className="mt-1"><b>{a.name}</b> · {a.issuer} · {fmtDate(a.issuedOn)}</div>}
    </div>
  );
}

/** One post in a list or on its own page. */
export function PostCard({ post, full, onChanged }: { post: any; full?: boolean; onChanged?: () => void }) {
  const [editing, setEditing] = useState(false);
  const { busy, error, run } = useAction();
  const remove = () => confirm("Delete this post? It will still count toward today's limit.") && run(async () => { await api(`/posts/${post.id}`, { method: "DELETE" }); onChanged?.(); });
  return (
    <article className="rounded-lg border border-line bg-white p-5">
      <div className="flex items-start justify-between gap-2">
        <AuthorLine post={post} />
        <div className="flex shrink-0 gap-1">
          {post.topic && <Badge>{post.topic.name}</Badge>}
          {post.type !== "diary" && <Badge tone="info">{label("postType", post.type)}</Badge>}
        </div>
      </div>
      {post.type === "blog" ? (
        <div className="mt-3">
          {post.coverUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={post.coverUrl} alt="" className={cx("mb-3 w-full rounded-md object-cover", full ? "max-h-80" : "max-h-48")} loading="lazy" />
          )}
          {full ? <h1 className="text-2xl font-semibold">{post.title}</h1> : <Link href={`/posts/${post.id}`} className="text-lg font-semibold hover:underline">{post.title}</Link>}
          {full ? <div className="mt-3"><Markdown text={post.body ?? ""} /></div> : <p className="mt-1 text-sm text-muted">{post.excerpt} <Link href={`/posts/${post.id}`} className="text-brand-700 underline">Read</Link></p>}
        </div>
      ) : editing ? (
        <DiaryEditor post={post} onDone={() => { setEditing(false); onChanged?.(); }} />
      ) : (
        <>
          {post.body && <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed">{post.body}</p>}
          {post.achievement && <AchievementBlock a={post.achievement} />}
        </>
      )}
      <ErrorText error={error} />
      <div className="mt-3 flex flex-wrap items-center gap-1 border-t border-line pt-2">
        {post.status === "published" && <LikeButton targetType="post" targetId={post.id} liked={post.viewerLiked} count={post.likeCount} />}
        {post.status === "published" && !full && <Link href={`/posts/${post.id}#comments`} className="rounded-md px-2 py-1 text-sm text-muted hover:bg-canvas">Comment{post.commentCount > 0 && ` · ${post.commentCount}`}</Link>}
        <span className="ml-auto flex gap-1">
          {post.canEdit && post.type !== "blog" && !editing && <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Edit</Button>}
          {post.canEdit && post.type === "blog" && <Link href={`/companies/${post.author.id}/blogs/${post.id}`} className="rounded-md px-2.5 py-1 text-sm text-brand-700 hover:bg-brand-50">Edit</Link>}
          {post.canDelete && <Button size="sm" variant="ghost" busy={busy} onClick={remove}>Delete</Button>}
          {full && post.status === "published" && !post.canDelete && <ReportButton targetType="post" targetId={post.id} />}
        </span>
      </div>
      {post.canEdit && post.status === "published" && post.editableUntil && (
        <p className="mt-1 text-xs text-muted">You can edit until {new Date(post.editableUntil).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}.</p>
      )}
    </article>
  );
}

function DiaryEditor({ post, onDone }: { post: any; onDone: () => void }) {
  const tax = useTaxonomy();
  const [body, setBody] = useState(post.body ?? "");
  const [topicId, setTopicId] = useState(String(post.topic?.id ?? ""));
  const { busy, error, run } = useAction();
  const save = () => run(async () => {
    await api(`/posts/${post.id}`, { method: "PATCH", body: post.type === "diary" ? { body, topicId: Number(topicId) } : { body } });
    onDone();
  });
  return (
    <div className="mt-2 space-y-2">
      <TextArea label="Edit" value={body} maxLength={LIMITS.diaryMax} onChange={(e) => setBody(e.target.value)} hint={`${body.length}/${LIMITS.diaryMax}`} />
      {post.type === "diary" && tax && <Select label="Topic" value={topicId} onChange={(e) => setTopicId(e.target.value)} options={tax.topics.map((t) => ({ value: t.id, label: t.name }))} />}
      <ErrorText error={error} />
      <div className="flex gap-2"><Button size="sm" busy={busy} onClick={save}>Save</Button><Button size="sm" variant="ghost" onClick={onDone}>Cancel</Button></div>
    </div>
  );
}

export function JobFeedCard({ job }: { job: any }) {
  return (
    <article className="rounded-lg border border-line border-l-4 border-l-brand-600 bg-white p-5">
      <div className="flex items-center gap-2 text-sm">
        <Link href={`/companies/${job.company.id}`} className="font-medium hover:underline">{job.company.name}</Link>
        <VerifiedBadge verified={job.company.verified} />
        <span className="text-muted">· is hiring · {timeAgo(job.publishedAt)}</span>
        <span className="ml-auto"><Badge tone="info">Job</Badge></span>
      </div>
      <Link href={`/jobs/${job.id}`} className="mt-2 block text-lg font-semibold hover:underline">{job.title}</Link>
      <p className="text-sm text-muted">
        {[job.locations.join(", "), label("workMode", job.workMode), label("employmentType", job.employmentType)].filter(Boolean).join(" · ")}
      </p>
      <p className="mt-1 text-sm">{salaryText(job.salary)} · Visa sponsorship: {job.visaSponsorship ? "Yes" : "No"}</p>
    </article>
  );
}

/** POST-01 composer: plain text, 500 characters, one topic, 3 a day. */
export function DiaryComposer({ onPosted }: { onPosted: () => void }) {
  const { me } = useSession();
  const tax = useTaxonomy();
  const quota = useApi<any>(me ? "/me/post-quota" : null);
  const [body, setBody] = useState("");
  const [topicId, setTopicId] = useState("");
  const { busy, error, run, setError } = useAction();
  useEffect(() => setError(null), [body, setError]);
  if (!me) return null;
  const used = quota.data?.diaries.used ?? 0;
  const left = LIMITS.dailyDiaries - used;
  const linkProblem = body ? diaryLinkProblem(body) : null;
  const post = () => run(async () => {
    await api("/posts", { body: { body, topicId: Number(topicId) } });
    setBody(""); setTopicId(""); quota.reload(); onPosted();
  });
  if (!me.account.emailVerified) return <Card><p className="text-sm text-muted">Verify your email to write diaries.</p></Card>;
  return (
    <Card>
      <label htmlFor="diary" className="text-sm font-medium">Share an experience</label>
      <textarea id="diary" value={body} onChange={(e) => setBody(e.target.value)} maxLength={LIMITS.diaryMax} disabled={left <= 0}
        placeholder="What did you learn or work through today? Plain text, no links."
        className="mt-1 min-h-24 w-full rounded-md border border-line px-3 py-2 text-sm focus:border-brand-600 focus:outline-none disabled:bg-canvas" />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <select aria-label="Topic" value={topicId} onChange={(e) => setTopicId(e.target.value)} disabled={left <= 0} className="rounded-md border border-line bg-white px-2 py-1.5 text-sm">
          <option value="">Choose a topic…</option>
          {tax?.topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <span className={cx("text-xs", body.length > LIMITS.diaryMax - 50 ? "text-amber-800" : "text-muted")}>{body.length}/{LIMITS.diaryMax}</span>
        <span className="text-xs text-muted">· {left > 0 ? `${left} of ${LIMITS.dailyDiaries} left today` : "Daily limit reached. Back tomorrow."}</span>
        <Button className="ml-auto" size="sm" busy={busy} disabled={!body.trim() || !topicId || !!linkProblem || left <= 0} onClick={post}>Post</Button>
      </div>
      {linkProblem && <p className="mt-1 text-xs text-red-700">{linkProblem}</p>}
      <div className="mt-2"><ErrorText error={error} /></div>
    </Card>
  );
}

/** Comments (CMT-01/02): two levels, reply, edit within 15 minutes, delete, report, like. */
export function Comments({ post }: { post: any }) {
  const { me } = useSession();
  const { data, reload } = useApi<any[]>(`/posts/${post.id}/comments`);
  const quota = useApi<any>(me ? "/me/post-quota" : null);
  const companies = (quota.data?.companies ?? []).filter((c: any) => c.verified);
  return (
    <section id="comments" className="rounded-lg border border-line bg-white p-5">
      <h2 className="mb-3 text-base font-semibold">Comments</h2>
      {me?.account.emailVerified ? <CommentForm postId={post.id} companies={companies} onDone={reload} /> : <p className="text-sm text-muted">{me ? "Verify your email to comment." : <><Link href="/login" className="underline">Log in</Link> to comment.</>}</p>}
      <ul className="mt-4 space-y-4">
        {(data ?? []).map((c) => (
          <li key={c.id}>
            <CommentItem c={c} postId={post.id} companies={companies} reload={reload} />
            {c.replies.length > 0 && (
              <ul className="ml-6 mt-3 space-y-3 border-l-2 border-line pl-4">
                {c.replies.map((r: any) => <li key={r.id}><CommentItem c={r} postId={post.id} companies={companies} reload={reload} parentId={c.id} /></li>)}
              </ul>
            )}
          </li>
        ))}
        {data && !data.length && <li className="text-sm text-muted">No comments yet.</li>}
      </ul>
    </section>
  );
}

function CommentForm({ postId, parentId, companies, onDone, initial, commentId, autoFocus }: { postId: string; parentId?: string; companies: any[]; onDone: () => void; initial?: string; commentId?: string; autoFocus?: boolean }) {
  const [body, setBody] = useState(initial ?? "");
  const [as, setAs] = useState("");
  const { busy, error, run } = useAction();
  const submit = () => run(async () => {
    if (commentId) await api(`/comments/${commentId}`, { method: "PATCH", body: { body } });
    else await api(`/posts/${postId}/comments`, { body: { body, parentId: parentId ?? null, asCompanyId: as || null } });
    setBody(""); onDone();
  });
  return (
    <div className="space-y-2">
      <textarea aria-label={commentId ? "Edit comment" : parentId ? "Reply" : "Write a comment"} autoFocus={autoFocus} value={body} maxLength={LIMITS.commentMax} onChange={(e) => setBody(e.target.value)}
        placeholder={parentId ? "Write a reply" : "Add a comment"} className="min-h-16 w-full rounded-md border border-line px-3 py-2 text-sm focus:border-brand-600 focus:outline-none" />
      <div className="flex flex-wrap items-center gap-2">
        {!commentId && companies.length > 0 && (
          <select aria-label="Comment as" value={as} onChange={(e) => setAs(e.target.value)} className="rounded-md border border-line bg-white px-2 py-1 text-sm">
            <option value="">Comment as yourself</option>
            {companies.map((c: any) => <option key={c.companyId} value={c.companyId}>As {c.name}</option>)}
          </select>
        )}
        <span className="text-xs text-muted">{body.length}/{LIMITS.commentMax}</span>
        <Button className="ml-auto" size="sm" busy={busy} disabled={!body.trim()} onClick={submit}>{commentId ? "Save" : parentId ? "Reply" : "Comment"}</Button>
      </div>
      <ErrorText error={error} />
    </div>
  );
}

function CommentItem({ c, postId, companies, reload, parentId }: { c: any; postId: string; companies: any[]; reload: () => void; parentId?: string }) {
  const { me } = useSession();
  const [mode, setMode] = useState<null | "reply" | "edit">(null);
  const { run } = useAction();
  if (c.status !== "active") return <p className="text-sm italic text-muted">This comment was deleted.</p>;
  const a = c.author;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-2 text-sm">
        <Link href={a.type === "company" ? `/companies/${a.id}` : `/people/${a.id}`} className="font-medium hover:underline">{a.name}</Link>
        {a.type === "company" && <VerifiedBadge verified={a.verified} />}
        <span className="text-xs text-muted">{timeAgo(c.createdAt)}{c.editedAt && " · Edited"}</span>
      </div>
      {mode === "edit" ? (
        <CommentForm postId={postId} commentId={c.id} initial={c.body} companies={[]} autoFocus onDone={() => { setMode(null); reload(); }} />
      ) : <p className="mt-0.5 whitespace-pre-line text-sm">{c.body}</p>}
      <div className="mt-1 flex flex-wrap items-center gap-1">
        <LikeButton targetType="comment" targetId={c.id} liked={c.viewerLiked} count={c.likeCount} />
        {me?.account.emailVerified && <button className="rounded-md px-2 py-1 text-sm text-muted hover:bg-canvas" onClick={() => setMode(mode === "reply" ? null : "reply")}>Reply</button>}
        {c.canEdit && <button className="rounded-md px-2 py-1 text-sm text-muted hover:bg-canvas" onClick={() => setMode(mode === "edit" ? null : "edit")}>Edit</button>}
        {c.canDelete && <button className="rounded-md px-2 py-1 text-sm text-muted hover:bg-canvas" onClick={() => confirm("Delete this comment?") && run(async () => { await api(`/comments/${c.id}`, { method: "DELETE" }); reload(); })}>Delete</button>}
        {me && !c.canDelete && <ReportButton targetType="comment" targetId={c.id} />}
      </div>
      {mode === "reply" && <div className="mt-2"><CommentForm postId={postId} parentId={parentId ?? c.id} companies={companies} autoFocus onDone={() => { setMode(null); reload(); }} /></div>}
    </div>
  );
}

/** A person's or company's posts, newest first, with "Show older". */
export function PostList({ path, empty }: { path: string; empty: string }) {
  const [items, setItems] = useState<any[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [v, setV] = useState(0);
  const { busy, run } = useAction();
  useEffect(() => {
    run(async () => { const r = await api<any>(path); setItems(r.items); setCursor(r.nextCursor); });
  }, [path, v, run]);
  if (!items) return null;
  return (
    <div className="space-y-3">
      {items.map((p) => <PostCard key={p.id} post={p} onChanged={() => setV(v + 1)} />)}
      {!items.length && <p className="text-sm text-muted">{empty}</p>}
      {cursor && <div className="text-center"><Button variant="secondary" busy={busy} onClick={() => run(async () => {
        const r = await api<any>(`${path}${path.includes("?") ? "&" : "?"}cursor=${cursor}`); setItems([...items, ...r.items]); setCursor(r.nextCursor);
      })}>Show older posts</Button></div>}
    </div>
  );
}
