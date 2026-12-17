"use client";
import { useState } from "react";
import { LIMITS } from "@connect/shared";
import { api } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { uploadImage } from "@/lib/upload";
import { Avatar, Button, Card, ErrorText, ImagePickButton, TextArea } from "./ui";

/** POST-03: 1-10 photos, a caption, and up to 20 tagged verified current employees. */
export function TeamPhotoComposer({ companyId, verified, onPosted }: { companyId: string; verified: boolean; onPosted: () => void }) {
  const [photos, setPhotos] = useState<{ id: string; url: string }[]>([]);
  const [caption, setCaption] = useState("");
  const [tags, setTags] = useState<{ id: string; name: string }[]>([]);
  const [q, setQ] = useState("");
  const people = useApi<any[]>(`/companies/${companyId}/taggable-people`);
  const up = useAction();
  const post = useAction();
  if (!verified) return null;
  const add = (files: File[]) => up.run(async () => {
    const room = LIMITS.teamPhotosMax - photos.length;
    const added: { id: string; url: string }[] = [];
    for (const f of files.slice(0, room)) added.push(await uploadImage(`/companies/${companyId}/media?purpose=team_photo`, f, "POST"));
    setPhotos((p) => [...p, ...added]);
  });
  const matches = (people.data ?? []).filter((p) => !tags.some((t) => t.id === p.id) && p.name.toLowerCase().includes(q.toLowerCase())).slice(0, 6);
  const submit = () => post.run(async () => {
    await api(`/companies/${companyId}/team-photos`, { body: { mediaIds: photos.map((p) => p.id), caption, taggedUserIds: tags.map((t) => t.id) } });
    setPhotos([]); setCaption(""); setTags([]); onPosted();
  });
  return (
    <Card title={<span id="team-photo">Post a team photo</span>}>
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {photos.map((p) => (
            <div key={p.id} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt="" className="h-24 w-24 rounded-md object-cover" />
              <button type="button" aria-label="Remove photo" onClick={() => setPhotos(photos.filter((x) => x.id !== p.id))}
                className="absolute right-1 top-1 rounded-full bg-white/90 px-1.5 text-xs shadow">×</button>
            </div>
          ))}
          {photos.length < LIMITS.teamPhotosMax && (
            <div className="grid h-24 w-24 place-items-center rounded-md border border-dashed border-line">
              <ImagePickButton multiple variant="ghost" busy={up.busy} onPick={add}>+ Photos</ImagePickButton>
            </div>
          )}
        </div>
        <p className="text-xs text-muted">Up to {LIMITS.teamPhotosMax} photos (JPG, PNG or WebP, 10 MB each). Location and camera details are removed.</p>
        <ErrorText error={up.error} />
        <TextArea label="Caption" value={caption} maxLength={LIMITS.teamPhotoCaptionMax} onChange={(e) => setCaption(e.target.value)} hint={`${caption.length}/${LIMITS.teamPhotoCaptionMax} · A YouTube link in the caption plays with the post`} />
        <div className="space-y-1">
          <label htmlFor="tag-search" className="block text-sm font-medium">Tag people ({tags.length}/{LIMITS.teamPhotoTagsMax})</label>
          <div className="flex flex-wrap gap-1">
            {tags.map((t) => <button key={t.id} type="button" onClick={() => setTags(tags.filter((x) => x.id !== t.id))} className="rounded-full bg-brand-50 px-2 py-0.5 text-xs text-brand-700">{t.name} ×</button>)}
          </div>
          <input id="tag-search" value={q} onChange={(e) => setQ(e.target.value)} disabled={tags.length >= LIMITS.teamPhotoTagsMax} placeholder="Type a name…"
            className="w-full rounded-md border border-line px-3 py-2 text-sm focus:border-brand-600 focus:outline-none" />
          {q && (
            <ul className="rounded-md border border-line bg-white text-sm">
              {matches.map((p) => (
                <li key={p.id}>
                  <button type="button" className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-canvas" onClick={() => { setTags([...tags, { id: p.id, name: p.name }]); setQ(""); }}>
                    <Avatar src={p.avatarUrl} name={p.name} size={24} /> {p.name}
                  </button>
                </li>
              ))}
              {!matches.length && <li className="px-3 py-1.5 text-muted">No verified current employees match</li>}
            </ul>
          )}
          <p className="text-xs text-muted">Only verified current employees can be tagged. Each person is notified and can remove their tag.</p>
        </div>
        <ErrorText error={post.error} />
        <Button busy={post.busy} disabled={!photos.length || up.busy} onClick={submit}>Post team photo</Button>
      </div>
    </Card>
  );
}
