"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LIMITS, youtubeId } from "@connect/shared";
import { api } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { topicLabel, useTaxonomy } from "@/lib/taxonomy";
import { Alert, Button, Card, ErrorText, ImagePickButton, Loading, PageHeader, Select, Tabs, TextInput } from "@/components/ui";
import { uploadImage } from "@/lib/upload";
import { Markdown } from "@/components/posts";

/** POST-04 editor: title, topic, cover image (upload or link), Markdown body (headings, lists, links, inline images), draft or publish. */
export default function BlogEditor() {
  const { id, postId } = useParams<{ id: string; postId: string }>();
  const isNew = postId === "new";
  const router = useRouter();
  const tax = useTaxonomy();
  const company = useApi<any>(`/companies/${id}`);
  const existing = useApi<any>(isNew ? null : `/posts/${postId}`);
  const [f, setF] = useState({ title: "", topicId: "", coverUrl: "", body: "" });
  const [view, setView] = useState("write");
  const { busy, error, run } = useAction();
  const img = useAction();
  const uploadBlogImage = (f: File) => img.run(async () => (await uploadImage<{ url: string }>(`/companies/${id}/media?purpose=blog_image`, f, "POST")).url);
  useEffect(() => {
    const p = existing.data;
    if (p) setF({ title: p.title ?? "", topicId: String(p.topic?.id ?? ""), coverUrl: p.coverUrl ?? "", body: p.body ?? "" });
  }, [existing.data]);
  if (company.error) return <Alert tone="bad">{company.error.message}</Alert>;
  if (!company.data || (!isNew && !existing.data && !existing.error)) return <Loading />;
  if (existing.error) return <Alert tone="bad">{existing.error.message}</Alert>;
  const p = existing.data;
  if (p && !p.canEdit) return <Alert tone="warn">This post can no longer be edited: published posts can be edited for {LIMITS.editWindowMinutes} minutes. <Link href={`/posts/${p.id}`} className="underline">View it</Link></Alert>;
  const fe = error?.fields ?? {};
  const payload = () => ({ title: f.title, topicId: Number(f.topicId) || undefined, coverUrl: f.coverUrl.trim() || null, body: f.body });
  const save = (publish: boolean) => run(async () => {
    let target = p?.id;
    if (isNew) {
      const r = await api<any>(`/companies/${id}/blogs`, { body: { ...payload(), publish } });
      target = r.id;
    } else {
      await api(`/posts/${p.id}`, { method: "PATCH", body: payload() });
      if (publish && p.status === "draft") await api(`/posts/${p.id}/publish`, { method: "POST" });
    }
    router.push(publish || p?.status === "published" ? `/posts/${target}` : `/companies/${id}/blogs`);
  });
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={isNew ? "New blog post" : p.status === "draft" ? "Edit draft" : "Edit post"} subtitle={<>For {company.data.name} · <Link href={`/companies/${id}/blogs`} className="underline">All posts</Link></>} />
      <Card>
        <div className="space-y-4">
          <TextInput label="Title" value={f.title} maxLength={LIMITS.blogTitleMax} onChange={(e) => setF({ ...f, title: e.target.value })} error={fe.title} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label="Topic" value={f.topicId} onChange={(e) => setF({ ...f, topicId: e.target.value })} placeholder="Choose…" options={(tax?.topics ?? []).map((t) => ({ value: t.id, label: topicLabel(t) }))} error={fe.topicId} />
            <div className="space-y-1">
              <TextInput label="Cover image (optional)" placeholder="Upload, or paste an https:// link" value={f.coverUrl} onChange={(e) => setF({ ...f, coverUrl: e.target.value })} error={fe.coverUrl} />
              <ImagePickButton busy={img.busy} onPick={async ([file]) => { const url = await uploadBlogImage(file); if (url) setF((x) => ({ ...x, coverUrl: url })); }}>Upload cover</ImagePickButton>
            </div>
          </div>
          <ErrorText error={img.error} />
          <div>
            <Tabs tabs={[{ id: "write", label: "Write" }, { id: "preview", label: "Preview" }]} value={view} onChange={setView} />
            {view === "write" ? (
              <>
                <textarea aria-label="Body" value={f.body} maxLength={LIMITS.blogMax} onChange={(e) => setF({ ...f, body: e.target.value })}
                  className="min-h-96 w-full rounded-md border border-line px-3 py-2 font-mono text-sm focus:border-brand-600 focus:outline-none" />
                <div className="mt-1"><ImagePickButton variant="ghost" busy={img.busy} onPick={async ([file]) => {
                  const url = await uploadBlogImage(file);
                  if (url) setF((x) => ({ ...x, body: `${x.body}${x.body && !x.body.endsWith("\n") ? "\n\n" : ""}![Describe the image](${url})\n` }));
                }}>+ Insert image</ImagePickButton> <VideoLinkAdder onAdd={(url) => setF((x) => ({ ...x, body: `${x.body}${x.body && !x.body.endsWith("\n") ? "\n\n" : ""}[Watch the video](${url})\n` }))} /></div>
                <p className="mt-1 text-xs text-muted">
                  {f.body.length.toLocaleString("en-IN")}/{LIMITS.blogMax.toLocaleString("en-IN")} · Formatting: <code>## Heading</code>, <code>- list item</code>, <code>[link text](https://…)</code>, <code>![image description](https://…)</code>, <code>**bold**</code>, <code>[Watch](https://youtu.be/…)</code> for a YouTube video
                </p>
              </>
            ) : (
              <div className="min-h-96 rounded-md border border-line p-4">
                {(f.coverUrl.startsWith("https://") || f.coverUrl.startsWith("/api/media/")) && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={f.coverUrl} alt="" className="mb-3 max-h-80 w-full rounded-md object-cover" />
                )}
                <h1 className="text-2xl font-semibold">{f.title || "Untitled"}</h1>
                <div className="mt-3"><Markdown text={f.body || "_Nothing written yet._"} /></div>
              </div>
            )}
            {fe.body && <p className="mt-1 text-xs text-red-700">{fe.body}</p>}
          </div>
          <ErrorText error={error} />
          <div className="flex flex-wrap gap-2">
            {(isNew || p.status === "draft") && <Button variant="secondary" busy={busy} onClick={() => save(false)}>Save draft</Button>}
            <Button busy={busy} disabled={!company.data.verified} onClick={() => save(true)}>{isNew || p.status === "draft" ? "Publish" : "Save changes"}</Button>
            {!company.data.verified && <span className="self-center text-xs text-muted">Publishing opens once the company is verified.</span>}
          </div>
          {(isNew || p.status === "draft") && <p className="text-xs text-muted">Publishing counts toward the company&apos;s {LIMITS.dailyCompanyPosts} posts a day. After publishing you can edit for {LIMITS.editWindowMinutes} minutes.</p>}
        </div>
      </Card>
    </div>
  );
}

/** Companies can share YouTube videos (17 Dec): the link plays in the blog. */
function VideoLinkAdder({ onAdd }: { onAdd: (url: string) => void }) {
  const [url, setUrl] = useState("");
  const ok = !!youtubeId(url);
  return (
    <span className="ml-2 inline-flex items-center gap-1">
      <input aria-label="YouTube link" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Paste a YouTube link"
        className="w-56 rounded-md border border-line px-2 py-1 text-sm focus:border-brand-600 focus:outline-none" />
      <Button size="sm" variant="ghost" disabled={!ok} onClick={() => { onAdd(url.trim()); setUrl(""); }}>+ Add video</Button>
    </span>
  );
}
