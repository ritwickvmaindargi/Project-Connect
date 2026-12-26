"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, qs } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { industryOptions, useTaxonomy } from "@/lib/taxonomy";
import { DiaryComposer, JobFeedCard, PostCard, TopicOptions } from "@/components/posts";
import { isStaff, useSession } from "@/lib/session";
import { Alert, Avatar, Button, ButtonLink, Card, ErrorText, Loading, Tabs } from "@/components/ui";
import { FollowButton } from "@/components/ReportButton";
import { AppStatus } from "@/components/status";
import { CourseSuggestions } from "@/components/courses";
import { ProfileViewsCard } from "@/components/profile-views";
import { InviteCard } from "@/components/invite";
import { HiringFeatures } from "@/components/landing-hiring";

// Welcome page: what sets Cohort apart (Ritwick, 21 Dec 2026). Never name another platform here.
const DIFFERENT: [string, string, string][] = [
  ["✓", "Work history companies confirm", "Each role on your profile is approved by the company, when you join and when you leave. Every change is recorded."],
  ["❝", "Recommendations from real colleagues", "Only people who share verified work history with you can recommend you, so every word comes from someone who saw your work."],
  ["◎", "Recruiters find you", "Turn on Open to work and recruiters from verified companies can find you by role, region, certifications and experience, then invite you to interview."],
  ["⊘", "Ad-free", "No ads, no sponsored posts and no paid boosts, anywhere on Cohort."],
  ["☕", "A feed worth reading", "Everyone posts at most twice a day, so the feed stays thoughtful instead of noisy."],
  ["#", "Posts stay on topic", "Every post sits in an industry and a topic. Members flag posts that drift off topic, and abuse and spam are blocked before they go up."],
  ["✉", "No cold messages", "You can message someone only when you both follow each other. Strangers can't slide into your inbox."],
  ["★", "Learn it, then prove it", "Pass a course's timed exam to earn a badge and a certificate anyone can check. Badges show on your profile and count as certifications."],
  ["✦", "Celebrate together", "Tag verified colleagues in your posts, show up in your company's team photos, and get cheered on for milestones like a new role or certification."],
  ["↗", "Grow with your colleagues", "Get recommendations from verified colleagues, earn course badges, and message people who follow you back."],
];

function Landing() {
  return (
    <div className="space-y-10 py-2">
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-brand-50 via-white to-accent-50 px-6 py-12 ring-1 ring-line sm:px-10">
       <div aria-hidden className="absolute -right-16 -top-16 h-56 w-56 rounded-full bg-brand-100/70" />
       <div aria-hidden className="absolute -bottom-20 right-24 h-40 w-40 rounded-full bg-accent-100/70" />
       <div className="relative max-w-2xl space-y-4">
        <p className="inline-flex rounded-full bg-accent-100 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-accent-700">The verified professional network</p>
        <h1 className="text-4xl font-semibold leading-tight text-brand-800">Grow alongside the people you work with.</h1>
        <p className="text-lg text-muted">Cohort is a calm professional network where your work history is confirmed by the companies you worked for. Share what you are working on, learn from people in your field, and build a reputation that is real.</p>
        <div className="flex gap-2"><ButtonLink href="/signup">Join free</ButtonLink><ButtonLink href="/login" variant="secondary">Log in</ButtonLink></div>
       </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {[
          ["Verified work history", "Your employer confirms your role when you join and when you leave, so your profile is something people can trust."],
          ["Share and learn", "Post work diaries and blogs, follow people in your industry, and catch up in a calm feed with no ads."],
          ["See where you stand", "Apply on Cohort and you see each step of your application with its date. If the answer is no, the company has to tell you why."],
        ].map(([t, d], i) => (
          <Card key={t} className="border-t-4 border-t-brand-600">
            <span aria-hidden className="mb-3 grid h-9 w-9 place-items-center rounded-lg bg-brand-50 text-lg text-brand-700">{["✓", "✎", "⏱"][i]}</span>
            <h2 className="font-semibold text-brand-800">{t}</h2><p className="mt-1 text-sm text-muted">{d}</p>
          </Card>
        ))}
      </div>
      <section aria-labelledby="different" className="space-y-5">
        <div className="text-center">
          <h2 id="different" className="text-2xl font-semibold text-brand-800">What makes Cohort different</h2>
          <p className="mt-1 text-muted">Built for trust and calm, not noise.</p>
        </div>
        <div className="grid gap-x-8 gap-y-6 rounded-2xl bg-white px-6 py-8 ring-1 ring-line sm:grid-cols-2 sm:px-10">
          {DIFFERENT.map(([icon, t, d]) => (
            <div key={t} className="flex gap-4">
              <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent-50 text-lg text-accent-700 ring-1 ring-accent-100">{icon}</span>
              <div><h3 className="font-semibold text-brand-800">{t}</h3><p className="mt-1 text-sm text-muted">{d}</p></div>
            </div>
          ))}
        </div>
      </section>
      <HiringFeatures />
      <div className="flex flex-col items-center gap-2 text-center">
        <p className="text-lg font-medium text-brand-800">Your work, confirmed. Your people, close by.</p>
        <ButtonLink href="/signup">Join Cohort free</ButtonLink>
      </div>
    </div>
  );
}

function Feed() {
  const tax = useTaxonomy();
  const { me } = useSession();
  const [tab, setTab] = useState<"following" | "explore">("following");
  const [industry, setIndustry] = useState("");
  const [topicId, setTopicId] = useState("");
  const [items, setItems] = useState<any[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const { busy, error, run } = useAction();
  const path = (c?: string | null) => `/feed/${tab}?${qs({ cursor: c, industry: tab === "explore" ? industry : "", topicId: tab === "explore" ? topicId : "" })}`;
  useEffect(() => {
    setItems(null);
    run(async () => { const r = await api<any>(path()); setItems(r.items); setCursor(r.nextCursor); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, industry, topicId, version]);
  const more = () => run(async () => { const r = await api<any>(path(cursor)); setItems([...(items ?? []), ...r.items]); setCursor(r.nextCursor); });
  const reload = () => setVersion((v) => v + 1);
  return (
    <div className="space-y-4">
      <DiaryComposer onPosted={() => { setTab("following"); reload(); }} />
      <Tabs tabs={[{ id: "following", label: "Following" }, { id: "explore", label: "Explore" }]} value={tab} onChange={(t) => setTab(t as any)} />
      {tab === "explore" && (
        <div className="flex flex-wrap gap-2">
          <select aria-label="Industry" value={industry} onChange={(e) => { setIndustry(e.target.value); setTopicId(""); }} className="rounded-md border border-line bg-white px-2 py-1.5 text-sm">
            <option value="">All industries</option>{industryOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <select aria-label="Topic" value={topicId} onChange={(e) => setTopicId(e.target.value)} className="rounded-md border border-line bg-white px-2 py-1.5 text-sm">
            <option value="">All topics</option>
            <TopicOptions topics={tax?.topics} first={me?.profile?.industry} industry={industry || null} />
          </select>
        </div>
      )}
      <ErrorText error={error} />
      {items === null ? <Loading /> : (
        <div className="space-y-3">
          {items.map((i) => i.kind === "job" ? <JobFeedCard key={"j" + i.job.id} job={i.job} /> : <PostCard key={i.post.id} post={i.post} onChanged={reload} />)}
          {!items.length && (
            <Card>
              <p className="text-sm text-muted">
                {tab === "following"
                  ? <>Nothing here yet. Follow people and companies to see their posts, in the order they were written. Try <button className="underline" onClick={() => setTab("explore")}>Explore</button> or <Link href="/search" className="underline">find people</Link>.</>
                  : "No posts match these filters."}
              </p>
            </Card>
          )}
          {cursor && <div className="text-center"><Button variant="secondary" busy={busy} onClick={more}>Show older posts</Button></div>}
          {items.length > 0 && !cursor && <p className="py-2 text-center text-xs text-muted">You&apos;re all caught up.</p>}
        </div>
      )}
    </div>
  );
}

/** FOL-03: people and companies to follow, by shared companies, role and industry. */
function Suggestions() {
  const { data, reload } = useApi<any>("/me/suggestions");
  if (!data || (!data.people.length && !data.companies.length)) return null;
  const row = (href: string, name: string, src: string | null, reason: string, type: "user" | "company", id: string, square = false) => (
    <li key={id} className="flex items-center gap-2 py-2">
      <Avatar src={src} name={name} size={36} square={square} />
      <div className="min-w-0 flex-1 text-sm">
        <Link href={href} className="block truncate font-medium hover:underline">{name}</Link>
        <span className="block truncate text-xs text-muted">{reason}</span>
      </div>
      <FollowButton targetType={type} targetId={id} following={false} onChange={reload} />
    </li>
  );
  return (
    <Card title="Suggested for you">
      <ul className="divide-y divide-line">
        {data.people.slice(0, 5).map((p: any) => row(`/people/${p.id}`, p.name, p.avatarUrl, p.reason, "user", p.id))}
        {data.companies.slice(0, 3).map((c: any) => row(`/companies/${c.id}`, c.name, c.logoUrl, c.reason, "company", c.id, true))}
      </ul>
    </Card>
  );
}

function Dashboard() {
  const { me } = useSession();
  const apps = useApi<any[]>("/me/applications");
  if (!me) return null;
  const active = (apps.data ?? []).filter((a) => ["applied", "viewed", "shortlisted", "interview"].includes(a.status));
  const posters = me.memberships.filter((m) => ["owner", "admin", "content_editor"].includes(m.role));
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold text-brand-800">Hello, {me.profile.name.split(" ")[0]}</h1>
      {me.applyReadiness.length > 0 && (
        <Alert tone="warn">
          Finish your profile to apply for jobs: {me.applyReadiness.join("; ")}. <Link href="/me?edit=1" className="underline">Edit profile</Link>
        </Alert>
      )}
      <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
        <Feed />
        <aside className="space-y-4">
          <Card title="Active applications" actions={<Link href="/applications" className="text-sm text-brand-700 underline">All</Link>}>
            {apps.loading ? <Loading /> : active.length ? (
              <ul className="divide-y divide-line">
                {active.slice(0, 5).map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <Link href={`/jobs/${a.job.id}`} className="hover:underline">{a.job.title} · {a.job.company.name}</Link>
                    <AppStatus status={a.status} />
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted">No active applications. <Link href="/jobs" className="underline">Find jobs</Link></p>}
          </Card>
          <ProfileViewsCard />
          <Suggestions />
          <CourseSuggestions />
          <InviteCard />
          <Card title="Your companies">
            {me.memberships.length ? (
              <ul className="space-y-2 text-sm">
                {me.memberships.map((m) => <li key={m.companyId}><Link href={m.role === "content_editor" ? `/companies/${m.companyId}/blogs` : `/companies/${m.companyId}/manage`} className="underline">{m.name}</Link> <span className="text-muted">· {m.role.replace("_", " ")}</span></li>)}
              </ul>
            ) : <p className="text-sm text-muted">Hiring? <Link href="/companies/new" className="underline">Create your company profile</Link> or ask your company&apos;s admin to give you a role.</p>}
            {posters.length > 0 && (
              <p className="mt-3 flex flex-col gap-1 text-sm">
                <Link href={`/companies/${posters[0].companyId}/blogs/new`} className="text-brand-700 underline">Write a company blog post</Link>
                <Link href={`/companies/${posters[0].companyId}/blogs#team-photo`} className="text-brand-700 underline">Post a team photo</Link>
              </p>
            )}
          </Card>
          <p className="px-1 text-xs text-muted">A calm feed: posts appear in the order they were written. No ads. <Link href="/settings#topics" className="underline">Mute topics</Link></p>
        </aside>
      </div>
    </div>
  );
}

export default function Home() {
  const { me, loading } = useSession();
  if (loading || isStaff(me)) return <Loading />; // admin accounts are sent to the console (see Nav)
  return me ? <Dashboard /> : <Landing />;
}
