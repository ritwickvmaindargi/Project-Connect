"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import { LIMITS, MEDIA_PATH_RE, diaryLinkProblem, youtubeId } from "@connect/shared";
import { api, fmtDate, salaryText } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { isStaff, useSession } from "@/lib/session";
import { industryOptions, topicGroups, useTaxonomy, type Item } from "@/lib/taxonomy";
import { Avatar, Badge, Button, Card, ErrorText, Select, TextArea, VerifiedBadge, ListedByBadge, cx } from "./ui";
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

/** Companies can share YouTube videos (17 Dec). Played from youtube-nocookie.com, so nothing loads from YouTube until it plays. */
export function YouTubeEmbed({ id, title }: { id: string; title?: string }) {
  return (
    <span className="my-3 block aspect-video w-full overflow-hidden rounded-md bg-black">
      <iframe src={`https://www.youtube-nocookie.com/embed/${id}`} title={title ?? "YouTube video"} className="h-full w-full" loading="lazy"
        allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; web-share" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
    </span>
  );
}
/** Blog bodies are Markdown (P1). Raw HTML is never rendered; links must be http(s); images https or uploaded here. */
export function Markdown({ text }: { text: string }) {
  return (
    <div className="prose-connect">
      <ReactMarkdown
        skipHtml
        urlTransform={(url) => (/^https?:\/\//i.test(url) || url.startsWith("/") ? defaultUrlTransform(url) : "")}
        components={{
          // A YouTube link in a company blog plays in place.
          a: ({ href, children }) => {
            const vid = href ? youtubeId(href) : null;
            return vid ? <YouTubeEmbed id={vid} /> : <a href={href} rel="noopener nofollow ugc" target="_blank">{children}</a>;
          },
          // eslint-disable-next-line @next/next/no-img-element
          img: ({ src, alt }) => (typeof src === "string" && (src.startsWith("https://") || MEDIA_PATH_RE.test(src)) ? <img src={src} alt={alt ?? ""} loading="lazy" /> : null),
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
    <div className="flex min-w-0 items-center gap-3">
    <Link href={href} tabIndex={-1} aria-hidden><Avatar src={a.type === "company" ? a.logoUrl : a.avatarUrl} name={a.name} size={40} square={a.type === "company"} /></Link>
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
      <Link href={href} className="font-medium hover:underline">{a.name}</Link>
      {a.type === "company" && <VerifiedBadge verified={a.verified} />}
      {a.type === "user" && a.isFresher && <Badge tone="info">Fresher</Badge>}
      {a.type === "user" && a.isStudent && <Badge tone="info">Student</Badge>}
      {a.headline && <span className="truncate text-muted">· {a.headline}</span>}
      <span className="text-muted">· <Link href={`/posts/${post.id}`} className="hover:underline" title={post.publishedAt ? new Date(post.publishedAt).toLocaleString("en-IN") : ""}>{post.publishedAt ? timeAgo(post.publishedAt) : "Draft"}</Link></span>
      {post.editedAt && <span className="text-muted">· Edited</span>}
    </div>
    </div>
  );
}

/** Tags on a person's post (17 Dec): "With" people and "at" their company. Tagged people and company Owners/Admins can remove a tag. */
function DiaryTags({ post, onChanged }: { post: any; onChanged?: () => void }) {
  const { run, busy, error } = useAction();
  const people: any[] = post.tagged ?? [];
  const companies: any[] = post.taggedCompanies ?? [];
  if (!people.length && !companies.length) return null;
  const untag = (url: string) => run(async () => { await api(url, { method: "DELETE" }); onChanged?.(); });
  return (
    <div className="mt-2 text-sm text-muted">
      <p className="flex flex-wrap items-center gap-1">
        {people.length > 0 && <span>With</span>}
        {people.map((t, i) => (
          <span key={t.id}><Link href={`/people/${t.id}`} className="font-medium text-ink hover:underline">{t.name}</Link>{i < people.length - 1 ? "," : ""}</span>
        ))}
        {companies.map((c) => (
          <span key={c.id} className="flex items-center gap-1">
            <span>{people.length ? "at" : "At"}</span>
            <Link href={`/companies/${c.id}`} className="inline-flex items-center gap-1 font-medium text-ink hover:underline"><Avatar src={c.logoUrl} name={c.name} size={18} square />{c.name}</Link>
            {c.viewerCanRemove && <button className="ml-1 text-xs text-brand-700 underline" disabled={busy} onClick={() => untag(`/posts/${post.id}/company-tags/${c.id}`)}>Remove company tag</button>}
          </span>
        ))}
        {post.viewerTagged && <button className="ml-2 text-xs text-brand-700 underline" disabled={busy} onClick={() => untag(`/posts/${post.id}/tags/me`)}>Remove my tag</button>}
      </p>
      <ErrorText error={error} />
    </div>
  );
}

/** Team photo post (POST-03): photo grid, caption and tagged people. */
function TeamPhotoBlock({ post, onChanged }: { post: any; onChanged?: () => void }) {
  const { run, busy } = useAction();
  const photos: any[] = post.photos ?? [];
  const [open, setOpen] = useState<number | null>(null);
  const grid = photos.length === 1 ? "grid-cols-1" : photos.length === 2 || photos.length === 4 ? "grid-cols-2" : "grid-cols-3";
  return (
    <div className="mt-3 space-y-2">
      {post.body && <p className="whitespace-pre-line text-[15px] leading-relaxed">{post.body}</p>}
      {post.videoId && <YouTubeEmbed id={post.videoId} />}
      <div className={cx("grid gap-1 overflow-hidden rounded-md", grid)}>
        {photos.map((ph, i) => (
          <button key={ph.id} type="button" onClick={() => setOpen(i)} className="block bg-canvas" aria-label={`Open photo ${i + 1} of ${photos.length}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={ph.url} alt="" loading="lazy" className={cx("w-full object-cover", photos.length === 1 ? "max-h-[28rem]" : "aspect-square")} />
          </button>
        ))}
      </div>
      {post.tagged?.length > 0 && (
        <p className="flex flex-wrap items-center gap-1 text-sm text-muted">
          <span>With</span>
          {post.tagged.map((t: any, i: number) => (
            <span key={t.id}><Link href={`/people/${t.id}`} className="font-medium text-ink hover:underline">{t.name}</Link>{i < post.tagged.length - 1 ? "," : ""}</span>
          ))}
          {post.viewerTagged && (
            <button className="ml-2 text-xs text-brand-700 underline" disabled={busy}
              onClick={() => run(async () => { await api(`/posts/${post.id}/tags/me`, { method: "DELETE" }); onChanged?.(); })}>Remove my tag</button>
          )}
        </p>
      )}
      {open != null && (
        <div role="dialog" aria-modal="true" aria-label="Photo" className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4" onClick={() => setOpen(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photos[open].url} alt="" className="max-h-full max-w-full rounded" />
          {photos.length > 1 && (
            <div className="absolute bottom-4 flex gap-2" onClick={(e) => e.stopPropagation()}>
              <Button size="sm" variant="secondary" onClick={() => setOpen((open + photos.length - 1) % photos.length)}>Previous</Button>
              <span className="self-center text-sm text-white">{open + 1} / {photos.length}</span>
              <Button size="sm" variant="secondary" onClick={() => setOpen((open + 1) % photos.length)}>Next</Button>
            </div>
          )}
          <button className="absolute right-4 top-4 rounded-md bg-white/90 px-3 py-1 text-sm" onClick={() => setOpen(null)}>Close</button>
        </div>
      )}
    </div>
  );
}

/** Readers can say a post is not about its topic. Enough flags take it out of that topic (Q4). */
function OffTopicButton({ post }: { post: any }) {
  const [flagged, setFlagged] = useState<boolean>(post.viewerFlaggedOffTopic);
  const { busy, run } = useAction();
  if (!post.canFlagOffTopic) return null;
  return (
    <button type="button" disabled={busy} aria-pressed={flagged}
      title={flagged ? "Take back your flag" : `Flag this post as not about ${post.topic.name}`}
      onClick={() => run(async () => { await api(`/posts/${post.id}/off-topic`, { method: flagged ? "DELETE" : "PUT" }); setFlagged(!flagged); })}
      className={cx("inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm hover:bg-canvas", flagged ? "font-medium text-amber-800" : "text-muted")}>
      <span aria-hidden>⚑</span> {flagged ? "Flagged off-topic" : "Off-topic?"}
    </button>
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
    <button type="button" disabled={!me || isStaff(me) || busy} onClick={toggle} aria-pressed={s.liked}
      className={cx("inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm hover:bg-canvas disabled:cursor-default", s.liked ? "font-medium text-brand-700" : "text-muted")}>
      <span aria-hidden>{s.liked ? "♥" : "♡"}</span> Like{s.count > 0 && <span>· {s.count}</span>}
    </button>
  );
}

function AchievementBlock({ a }: { a: any }) {
  return (
    <div className="mt-2 rounded-md border border-line bg-canvas p-3 text-sm">
      <div className="text-xs font-medium uppercase tracking-wide text-muted">{a.kind === "education" ? "Education" : "Certification"} · {a.verifiedCourse ? <span className="text-green-800">✓ Verified course</span> : "Self-declared"}</div>
      {a.kind === "education"
        ? <div className="mt-1"><b>{a.degree}</b>{a.field && `, ${a.field}`} · {a.institution} · {a.startYear}–{a.endYear ?? "present"}</div>
        : <div className="mt-1"><b>{a.name}</b> · {a.issuer} · {fmtDate(a.issuedOn)}{a.verifiedCourse && a.credentialRef && <> · <Link href={a.credentialRef} className="underline">certificate</Link></>}</div>}
    </div>
  );
}

/** Tells the diary composer to refresh "N of 2 left today" after a reshare. */
const QUOTA_EVENT = "connect:post-quota";

/**
 * 17 Dec: reshare someone else's post to your profile and your followers' feeds, with an optional note.
 * A reshare is one of your 2 posts a day, together with diaries.
 */
function ReshareButton({ post, onChanged }: { post: any; onChanged?: () => void }) {
  const { me } = useSession();
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<boolean>(post.viewerReshared);
  const [count, setCount] = useState<number>(post.reshareCount ?? 0);
  const quota = useApi<any>(open && me ? "/me/post-quota" : null);
  const [body, setBody] = useState("");
  const { busy, error, run } = useAction();
  if (!post.canReshare || !me?.account.emailVerified) return null;
  const left = quota.data ? LIMITS.dailyDiaries - quota.data.diaries.used : null;
  const linkProblem = body ? diaryLinkProblem(body) : null;
  const share = () => run(async () => {
    await api(`/posts/${post.id}/reshare`, { body: { body } });
    setDone(true); setCount(count + 1); setOpen(false); setBody("");
    window.dispatchEvent(new Event(QUOTA_EVENT));
    onChanged?.();
  });
  return (
    <>
      <button type="button" disabled={done} onClick={() => setOpen(!open)} aria-expanded={open}
        className={cx("inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm hover:bg-canvas disabled:cursor-default", done ? "font-medium text-brand-700" : "text-muted")}>
        <span aria-hidden>↻</span> {done ? "Reshared" : "Reshare"}{count > 0 && <span>· {count}</span>}
      </button>
      {open && (
        <div className="order-last mt-2 w-full space-y-2 rounded-md border border-line bg-canvas p-3">
          <label htmlFor={`reshare-${post.id}`} className="text-sm font-medium">Reshare to your profile and followers</label>
          <textarea id={`reshare-${post.id}`} autoFocus value={body} onChange={(e) => setBody(e.target.value)} maxLength={LIMITS.diaryMax}
            placeholder="Add a note (optional). Plain text, no links."
            className="min-h-16 w-full rounded-md border border-line bg-white px-3 py-2 text-sm focus:border-brand-600 focus:outline-none" />
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted">{body.length}/{LIMITS.diaryMax}</span>
            {left != null && <span className="text-xs text-muted">· {left > 0 ? `Uses 1 of your ${left} posts left today` : "Daily limit reached. Back tomorrow."}</span>}
            <span className="ml-auto flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
              <Button size="sm" busy={busy} disabled={!!linkProblem || left === 0} onClick={share}>Reshare</Button>
            </span>
          </div>
          {linkProblem && <p className="text-xs text-red-700">{linkProblem.replace("Diaries", "Notes")}</p>}
          <ErrorText error={error} />
        </div>
      )}
    </>
  );
}

/** One post in a list or on its own page. `embedded` shows a reshared post inside the reshare, without its own actions. */
export function PostCard({ post, full, embedded, onChanged }: { post: any; full?: boolean; embedded?: boolean; onChanged?: () => void }) {
  const { me } = useSession();
  const staff = isStaff(me);
  const [editing, setEditing] = useState(false);
  const { busy, error, run } = useAction();
  const remove = () => confirm("Delete this post? It will still count toward today's limit.") && run(async () => { await api(`/posts/${post.id}`, { method: "DELETE" }); onChanged?.(); });
  const isReshare = post.type === "reshare";
  // On a reshare card, the Reshare button shares the original post.
  const reshareTarget = isReshare ? post.reshareOf : post;
  return (
    <article className={embedded ? "rounded-lg border border-line bg-white p-4" : "rounded-lg border border-line bg-white p-5"}>
      {isReshare && <p className="mb-2 text-xs font-medium text-muted"><span aria-hidden>↻ </span>{post.author.name} reshared</p>}
      <div className="flex items-start justify-between gap-2">
        <AuthorLine post={post} />
        <div className="flex shrink-0 gap-1">
          {post.topic && <Badge>{post.topic.name}</Badge>}
          {post.type !== "diary" && !isReshare && <Badge tone="info">{label("postType", post.type)}</Badge>}
        </div>
      </div>
      {post.type === "blog" ? (
        <div className="mt-3">
          {post.coverUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={post.coverUrl} alt="" className={cx("mb-3 w-full rounded-md object-cover", full ? "max-h-80" : "max-h-48")} loading="lazy" />
          )}
          {full ? <h1 className="text-2xl font-semibold">{post.title}</h1> : <Link href={`/posts/${post.id}`} className="text-lg font-semibold hover:underline">{post.title}</Link>}
          {full ? <div className="mt-3"><Markdown text={post.body ?? ""} /></div> : <>
            <p className="mt-1 text-sm text-muted">{post.excerpt} <Link href={`/posts/${post.id}`} className="text-brand-700 underline">Read</Link></p>
            {post.videoId && <YouTubeEmbed id={post.videoId} title={post.title} />}
          </>}
        </div>
      ) : post.type === "team_photo" && !editing ? (
        <TeamPhotoBlock post={post} onChanged={onChanged} />
      ) : editing ? (
        <DiaryEditor post={post} onDone={() => { setEditing(false); onChanged?.(); }} />
      ) : (
        <>
          {post.body && <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed">{post.body}</p>}
          {post.achievement && <AchievementBlock a={post.achievement} />}
          {post.type === "diary" && <DiaryTags post={post} onChanged={onChanged} />}
        </>
      )}
      {isReshare && (
        <div className="mt-3">
          {post.reshareOf
            ? <PostCard post={post.reshareOf} embedded />
            : <p className="rounded-md border border-dashed border-line bg-canvas p-3 text-sm text-muted">This post is no longer available.</p>}
        </div>
      )}
      {post.offTopic && post.topic && (
        <p className="mt-2 rounded-md bg-amber-50 px-3 py-1.5 text-xs text-amber-900">Readers say this post is not about {post.topic.name}, so it no longer shows under that topic.</p>
      )}
      <ErrorText error={error} />
      {embedded ? (
        <p className="mt-2 text-xs text-muted">
          {post.likeCount > 0 && `${post.likeCount} like${post.likeCount === 1 ? "" : "s"} · `}
          <Link href={`/posts/${post.id}`} className="text-brand-700 hover:underline">Open the original post</Link>
        </p>
      ) : <>
      <div className="mt-3 flex flex-wrap items-center gap-1 border-t border-line pt-2">
        {post.status === "published" && <LikeButton targetType="post" targetId={post.id} liked={post.viewerLiked} count={post.likeCount} />}
        {post.status === "published" && !full && <Link href={`/posts/${post.id}#comments`} className="rounded-md px-2 py-1 text-sm text-muted hover:bg-canvas">Comment{post.commentCount > 0 && ` · ${post.commentCount}`}</Link>}
        {post.status === "published" && reshareTarget && !staff && <ReshareButton key={reshareTarget.id} post={reshareTarget} onChanged={onChanged} />}
        {post.status === "published" && !staff && <OffTopicButton post={post} />}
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
      </>}
    </article>
  );
}

function DiaryEditor({ post, onDone }: { post: any; onDone: () => void }) {
  const tax = useTaxonomy();
  const { me } = useSession();
  const [body, setBody] = useState(post.body ?? "");
  const [topicId, setTopicId] = useState(String(post.topic?.id ?? ""));
  // A post on a retired (non-industry) topic must move to an industry topic when edited.
  useEffect(() => { if (tax && topicId && !tax.topics.some((t) => String(t.id) === topicId)) setTopicId(""); }, [tax, topicId]);
  const { busy, error, run } = useAction();
  const save = () => run(async () => {
    await api(`/posts/${post.id}`, { method: "PATCH", body: post.type === "diary" ? { body, topicId: Number(topicId) } : post.type === "team_photo" ? { caption: body } : { body } });
    onDone();
  });
  return (
    <div className="mt-2 space-y-2">
      <TextArea label={post.type === "team_photo" ? "Edit caption" : "Edit"} value={body} maxLength={LIMITS.diaryMax} onChange={(e) => setBody(e.target.value)} hint={`${body.length}/${LIMITS.diaryMax}`} />
      {post.type === "diary" && tax && <div className="grid gap-2 sm:grid-cols-2"><IndustryTopicPicker topics={tax.topics} topicId={topicId} onChange={setTopicId} /></div>}
      <ErrorText error={error} />
      <div className="flex gap-2"><Button size="sm" busy={busy} onClick={save}>Save</Button><Button size="sm" variant="ghost" onClick={onDone}>Cancel</Button></div>
    </div>
  );
}

export function JobFeedCard({ job }: { job: any }) {
  return (
    <article className="rounded-lg border border-line border-l-4 border-l-brand-600 bg-white p-5">
      <div className="flex items-center gap-2 text-sm">
        {job.listedByPlatform ? <><span className="font-medium">{job.employerName}</span> <ListedByBadge name={job.company.name} /></> : <>
        <Link href={`/companies/${job.company.id}`} className="font-medium hover:underline">{job.company.name}</Link>
        <VerifiedBadge verified={job.company.verified} /></>}
        <span className="text-muted">· is hiring · {timeAgo(job.publishedAt)}</span>
        <span className="ml-auto"><Badge tone="info">Job</Badge></span>
      </div>
      <Link href={`/jobs/${job.id}`} className="mt-2 block text-lg font-semibold hover:underline">{job.title}</Link>
      <p className="text-sm text-muted">
        {[job.locations.join(", "), label("workMode", job.workMode), label("employmentType", job.employmentType)].filter(Boolean).join(" · ")}
      </p>
      <p className="mt-1 text-sm">{job.salary.min == null ? "Salary not disclosed" : salaryText(job.salary)}{job.visaSponsorship != null && <> · Visa sponsorship: {job.visaSponsorship ? "Yes" : "No"}</>}</p>
    </article>
  );
}

/** Topic choices grouped by industry: posting topics are about the industry only (17 Dec). */
export function TopicOptions({ topics, first, industry }: { topics?: Item[]; first?: string | null; industry?: string | null }) {
  return <>{topicGroups(topics ?? [], first, industry).map((g) => (
    <optgroup key={g.industry} label={g.label}>{g.topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>
  ))}</>;
}

/**
 * 17 Dec (Ritwick): people can post under any industry's topics, but must choose the industry first, then a topic in it.
 * The industry starts empty for a new post; editing starts from the post's current topic.
 */
export function IndustryTopicPicker({ topics, topicId, onChange, disabled, compact, error }: {
  topics?: Item[]; topicId: string; onChange: (topicId: string) => void; disabled?: boolean; compact?: boolean; error?: string;
}) {
  const current = topics?.find((t) => String(t.id) === topicId);
  const [industry, setIndustry] = useState<string>(current?.industry ?? "");
  useEffect(() => { if (current?.industry) setIndustry(current.industry); }, [current?.industry]);
  const inIndustry = (topics ?? []).filter((t) => t.industry === industry);
  const pickIndustry = (v: string) => { setIndustry(v); if (!topics?.some((t) => String(t.id) === topicId && t.industry === v)) onChange(""); };
  if (compact) {
    const cls = "rounded-md border border-line bg-white px-2 py-1.5 text-sm";
    return (
      <>
        <select aria-label="Industry" value={industry} onChange={(e) => pickIndustry(e.target.value)} disabled={disabled} className={cls}>
          <option value="">Choose an industry…</option>
          {industryOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <select aria-label="Topic" value={topicId} onChange={(e) => onChange(e.target.value)} disabled={disabled || !industry} className={cls}>
          <option value="">{industry ? "Choose a topic…" : "Then a topic"}</option>
          {inIndustry.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </>
    );
  }
  return (
    <>
      <Select label="Industry" value={industry} onChange={(e) => pickIndustry(e.target.value)} placeholder="Choose an industry…" options={industryOptions} disabled={disabled} />
      <Select label="Topic" value={topicId} onChange={(e) => onChange(e.target.value)} placeholder={industry ? "Choose a topic…" : "Choose an industry first"}
        options={inIndustry.map((t) => ({ value: t.id, label: t.name }))} disabled={disabled || !industry} error={error} />
    </>
  );
}

/** POST-01 composer: plain text, 500 characters, one topic, LIMITS.dailyDiaries a day. */
export function DiaryComposer({ onPosted }: { onPosted: () => void }) {
  const { me } = useSession();
  const tax = useTaxonomy();
  const quota = useApi<any>(me && !isStaff(me) ? "/me/post-quota" : null);
  const [body, setBody] = useState("");
  const [topicId, setTopicId] = useState("");
  const [tagging, setTagging] = useState(false);
  const [tags, setTags] = useState<{ id: string; name: string }[]>([]);
  const [companyTag, setCompanyTag] = useState<{ id: string; name: string } | null>(null);
  const { busy, error, run, setError } = useAction();
  useEffect(() => setError(null), [body, setError]);
  const reloadQuota = quota.reload;
  useEffect(() => {
    window.addEventListener(QUOTA_EVENT, reloadQuota);
    return () => window.removeEventListener(QUOTA_EVENT, reloadQuota);
  }, [reloadQuota]);
  if (!me) return null;
  const used = quota.data?.diaries.used ?? 0;
  const left = LIMITS.dailyDiaries - used;
  const linkProblem = body ? diaryLinkProblem(body) : null;
  const post = () => run(async () => {
    await api("/posts", { body: { body, topicId: Number(topicId), taggedUserIds: tags.map((t) => t.id), taggedCompanyId: companyTag?.id ?? null } });
    setBody(""); setTopicId(""); setTags([]); setCompanyTag(null); setTagging(false); quota.reload(); onPosted();
  });
  if (!me.account.emailVerified) return <Card><p className="text-sm text-muted">Verify your email to write diaries.</p></Card>;
  return (
    <Card>
      <label htmlFor="diary" className="text-sm font-medium">Share an experience</label>
      <textarea id="diary" value={body} onChange={(e) => setBody(e.target.value)} maxLength={LIMITS.diaryMax} disabled={left <= 0}
        placeholder="What did you learn or work through today? Plain text, no links."
        className="mt-1 min-h-24 w-full rounded-md border border-line px-3 py-2 text-sm focus:border-brand-600 focus:outline-none disabled:bg-canvas" />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <IndustryTopicPicker compact topics={tax?.topics} topicId={topicId} onChange={setTopicId} disabled={left <= 0} />
        <span className={cx("text-xs", body.length > LIMITS.diaryMax - 50 ? "text-amber-800" : "text-muted")}>{body.length}/{LIMITS.diaryMax}</span>
        <span className="text-xs text-muted" title="Diaries and reshares share the daily limit">· {left > 0 ? `${left} of ${LIMITS.dailyDiaries} posts left today` : "Daily limit reached. Back tomorrow."}</span>
        <span className="ml-auto flex gap-2">
          <Button size="sm" variant="ghost" disabled={left <= 0} onClick={() => setTagging(!tagging)} aria-expanded={tagging}>
            Tag{tags.length + (companyTag ? 1 : 0) > 0 ? ` · ${tags.length + (companyTag ? 1 : 0)}` : ""}
          </Button>
          <Button size="sm" busy={busy} disabled={!body.trim() || !topicId || !!linkProblem || left <= 0} onClick={post}>Post</Button>
        </span>
      </div>
      {tagging && <DiaryTagPicker tags={tags} setTags={setTags} companyTag={companyTag} setCompanyTag={setCompanyTag} />}
      {linkProblem && <p className="mt-1 text-xs text-red-700">{linkProblem}</p>}
      <div className="mt-2"><ErrorText error={error} /></div>
    </Card>
  );
}

/** 17 Dec: tag your company (verified current job), verified colleagues and your followers. */
function DiaryTagPicker({ tags, setTags, companyTag, setCompanyTag }: {
  tags: { id: string; name: string }[]; setTags: (t: { id: string; name: string }[]) => void;
  companyTag: { id: string; name: string } | null; setCompanyTag: (c: { id: string; name: string } | null) => void;
}) {
  const data = useApi<{ companies: any[]; people: any[] }>("/me/taggable");
  const [q, setQ] = useState("");
  const companies = data.data?.companies ?? [];
  const matches = (data.data?.people ?? []).filter((p) => !tags.some((t) => t.id === p.id) && p.name.toLowerCase().includes(q.toLowerCase())).slice(0, 6);
  const full = tags.length >= LIMITS.diaryTagsMax;
  return (
    <div className="mt-3 space-y-2 rounded-md border border-line bg-canvas/50 p-3">
      <div className="flex flex-wrap items-center gap-1 text-sm">
        <span className="mr-1 font-medium">Company</span>
        {companies.length === 0 && <span className="text-xs text-muted">You can tag a company once your current job there is verified.</span>}
        {companies.map((c) => {
          const on = companyTag?.id === c.id;
          return (
            <button key={c.id} type="button" aria-pressed={on} onClick={() => setCompanyTag(on ? null : { id: c.id, name: c.name })}
              className={cx("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs", on ? "border-brand-600 bg-brand-50 text-brand-700" : "border-line bg-white")}>
              <Avatar src={c.logoUrl} name={c.name} size={16} square /> {c.name}{on && " ✓"}
            </button>
          );
        })}
      </div>
      <div className="space-y-1">
        <label htmlFor="diary-tag-search" className="block text-sm font-medium">People ({tags.length}/{LIMITS.diaryTagsMax})</label>
        <div className="flex flex-wrap gap-1">
          {tags.map((t) => <button key={t.id} type="button" onClick={() => setTags(tags.filter((x) => x.id !== t.id))} className="rounded-full bg-brand-50 px-2 py-0.5 text-xs text-brand-700">{t.name} ×</button>)}
        </div>
        <input id="diary-tag-search" value={q} onChange={(e) => setQ(e.target.value)} disabled={full} placeholder={full ? "Tag limit reached" : "Type a colleague's or follower's name…"}
          className="w-full rounded-md border border-line bg-white px-3 py-2 text-sm focus:border-brand-600 focus:outline-none" />
        {q && (
          <ul className="rounded-md border border-line bg-white text-sm">
            {matches.map((p) => (
              <li key={p.id}>
                <button type="button" className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-canvas" onClick={() => { setTags([...tags, { id: p.id, name: p.name }]); setQ(""); }}>
                  <Avatar src={p.avatarUrl} name={p.name} size={24} /> {p.name}
                  <span className="ml-auto text-xs text-muted">{[p.colleague && "Colleague", p.follower && "Follows you"].filter(Boolean).join(" · ")}</span>
                </button>
              </li>
            ))}
            {!matches.length && <li className="px-3 py-1.5 text-muted">No colleagues or followers match</li>}
          </ul>
        )}
        <p className="text-xs text-muted">You can tag verified colleagues and people who follow you. They are notified and can remove their tag.</p>
      </div>
    </div>
  );
}

/** Comments (CMT-01/02): two levels, reply, edit within 15 minutes, delete, report, like. */
export function Comments({ post }: { post: any }) {
  const { me } = useSession();
  const { data, reload } = useApi<any[]>(`/posts/${post.id}/comments`);
  const quota = useApi<any>(me && !isStaff(me) ? "/me/post-quota" : null);
  const companies = (quota.data?.companies ?? []).filter((c: any) => c.verified);
  return (
    <section id="comments" className="rounded-lg border border-line bg-white p-5">
      <h2 className="mb-3 text-base font-semibold">Comments</h2>
      {isStaff(me) ? <p className="text-sm text-muted">Admin accounts can read comments but not write them.</p> : me?.account.emailVerified ? <CommentForm postId={post.id} companies={companies} onDone={reload} /> : <p className="text-sm text-muted">{me ? "Verify your email to comment." : <><Link href="/login" className="underline">Log in</Link> to comment.</>}</p>}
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
        <Avatar src={a.type === "company" ? a.logoUrl : a.avatarUrl} name={a.name} size={24} square={a.type === "company"} />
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
