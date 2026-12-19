"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useApi } from "@/lib/hooks";
import { Alert, ButtonLink, Card, Loading, PageHeader, VerifiedBadge } from "@/components/ui";
import { PostList, timeAgo } from "@/components/posts";
import { useSession } from "@/lib/session";
import { useState } from "react";
import { TeamPhotoComposer } from "@/components/TeamPhotoComposer";

/** POST-03/04/05: a company's team photos, blog posts and drafts, for its Owners, Admins and Content Editors. */
export default function CompanyBlogs() {
  const { id } = useParams<{ id: string }>();
  const { me } = useSession();
  const { data: c, error } = useApi<any>(`/companies/${id}`);
  const canPost = ["owner", "admin", "content_editor"].includes(c?.viewerRole);
  const drafts = useApi<any>(canPost ? `/companies/${id}/posts?drafts=true` : null);
  const quota = useApi<any>(me ? "/me/post-quota" : null);
  const [v, setV] = useState(0);
  if (error) return <Alert tone="bad">{error.message}</Alert>;
  if (!c) return <Loading />;
  if (!canPost) return <Alert tone="bad">Only Owners, Admins and Content Editors can manage this company&apos;s posts.</Alert>;
  const q = quota.data?.companies.find((x: any) => x.companyId === id);
  return (
    <div className="space-y-6">
      <PageHeader
        title={<span className="flex items-center gap-2">{c.name} posts <VerifiedBadge verified={c.verified} /></span>}
        subtitle={<>{q ? `${Math.max(0, q.limit - q.used)} of ${q.limit} posts left today. Job postings don't count.` : ""} · <Link href={`/companies/${id}`} className="underline">Public page</Link>{c.viewerRole !== "content_editor" && <> · <Link href={`/companies/${id}/manage`} className="underline">Manage company</Link></>}</>}
        actions={<ButtonLink href={`/companies/${id}/blogs/new`}>New blog post</ButtonLink>}
      />
      {!c.verified && <Alert tone="warn">You can write drafts now. Publishing opens once the company is verified.</Alert>}
      <TeamPhotoComposer companyId={id} verified={c.verified} onPosted={() => { setV(v + 1); quota.reload(); }} />
      <Card title="Blog drafts">
        <ul className="divide-y divide-line">
          {(drafts.data?.items ?? []).map((p: any) => (
            <li key={p.id} className="flex items-center justify-between py-2 text-sm">
              <Link href={`/companies/${id}/blogs/${p.id}`} className="font-medium hover:underline">{p.title}</Link>
              <span className="text-muted">started {timeAgo(p.createdAt)}</span>
            </li>
          ))}
          {drafts.data && !drafts.data.items.length && <li className="py-2 text-sm text-muted">No drafts.</li>}
        </ul>
      </Card>
      <div>
        <h2 className="mb-3 text-base font-semibold">Published</h2>
        <PostList key={v} path={`/companies/${id}/posts`} empty="Nothing published yet." />
      </div>
    </div>
  );
}
