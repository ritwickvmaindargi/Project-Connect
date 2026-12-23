"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { COURSE_LEVELS, LABELS, LIMITS, youtubeId } from "@connect/shared";
import { api, fmtDate } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { industryOptions, useTaxonomy } from "@/lib/taxonomy";
import { uploadImage } from "@/lib/upload";
import { Markdown } from "@/components/posts";
import { Alert, Badge, Button, Card, Checkbox, ErrorText, ImagePickButton, Loading, MultiPick, PageHeader, Select, Tabs, TextArea, TextInput } from "@/components/ui";

const uploadCourseImage = async (f: File) => (await uploadImage<{ url: string }>("/admin/course-media", f, "POST")).url;

/** COU-28: course editor. Chapters are written like a blog post: one page each, with images. */
export default function CourseEditor() {
  const { id } = useParams<{ id: string }>();
  const { me, loading } = useSession();
  const { data: c, error, reload } = useApi<any>(`/admin/courses/${id}`);
  const [tab, setTab] = useState("chapters");
  if (loading) return <Loading />;
  if (me?.account.platformRole !== "admin") return <Alert tone="bad">Platform Admins only.</Alert>;
  if (error) return <Alert tone="bad">{error.message}</Alert>;
  if (!c) return <Loading />;
  return (
    <div className="space-y-4">
      <PageHeader title={c.title} subtitle={<span className="flex flex-wrap items-center gap-2"><Link href="/admin?tab=courses" className="underline">All courses</Link>
        <Badge tone={c.status === "published" ? "good" : c.status === "draft" ? "warn" : "neutral"}>{c.status}</Badge>
        {c.status !== "draft" && <Link href={`/courses/${c.id}`} className="underline">View as a learner</Link>}</span>} />
      <StatusBar c={c} reload={reload} />
      <Tabs tabs={[{ id: "chapters", label: `Chapters (${c.chapters.length})` }, { id: "questions", label: `Exam questions (${c.questions.length})` }, { id: "details", label: "Details and price" }, { id: "learners", label: `Learners (${c.stats.learners})` }]} value={tab} onChange={setTab} />
      {tab === "details" && <Details c={c} reload={reload} />}
      {tab === "chapters" && <Chapters c={c} reload={reload} />}
      {tab === "questions" && <Questions c={c} reload={reload} />}
      {tab === "learners" && <Learners c={c} reload={reload} />}
    </div>
  );
}

function StatusBar({ c, reload }: { c: any; reload: () => void }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  const set = (status: string) => run(async () => { await api(`/admin/courses/${c.id}/status`, { body: { status } }); reload(); });
  return (
    <Card>
      {c.status === "draft" && c.publishProblems.length > 0 && (
        <Alert tone="warn">Before publishing: <ul className="mt-1 list-disc pl-5">{c.publishProblems.map((p: string) => <li key={p}>{p}</li>)}</ul></Alert>
      )}
      <ErrorText error={error} />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {c.status !== "published" && <Button busy={busy} disabled={c.publishProblems.length > 0} onClick={() => set("published")}>Publish</Button>}
        {c.status === "published" && <Button variant="secondary" busy={busy} onClick={() => set("draft")}>Unpublish</Button>}
        {c.status !== "retired" && c.status !== "draft" && <Button variant="secondary" busy={busy} onClick={() => set("retired")}>Retire</Button>}
        {c.status === "draft" && c.stats.learners === 0 && <Button variant="danger" busy={busy} onClick={() => run(async () => { if (!window.confirm("Delete this draft course?")) return; await api(`/admin/courses/${c.id}`, { method: "DELETE" }); router.push("/admin?tab=courses"); })}>Delete draft</Button>}
        <span className="text-sm text-muted">{c.free ? "Free" : `₹${c.priceInr.toLocaleString("en-IN")}`} · exam draws {c.questionsDrawn} of {c.questionCount} questions · {c.timeLimitMin} min · pass {c.passMark}%</span>
      </div>
    </Card>
  );
}

function Details({ c, reload }: { c: any; reload: () => void }) {
  const tax = useTaxonomy();
  const [f, setF] = useState<any>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  const img = useAction();
  useEffect(() => {
    setF({ title: c.title, summary: c.summary, industry: c.industry, level: c.level, free: c.free, priceInr: String(c.priceInr || ""), coverUrl: c.coverUrl ?? "",
      passMark: String(c.passMark), questionsDrawn: String(c.questionsDrawn), timeLimitMin: String(c.timeLimitMin), roleIds: c.roles.map((r: any) => r.id), skillIds: c.skills.map((s: any) => s.id), certCatalogId: String(c.certification?.id ?? "") });
  }, [c]);
  if (!f) return <Loading />;
  const fe = error?.fields ?? {};
  const save = () => run(async () => {
    const r = await api<any>(`/admin/courses/${c.id}`, { method: "PUT", body: {
      title: f.title, summary: f.summary, industry: f.industry, level: f.level, priceInr: f.free ? 0 : Number(f.priceInr) || 0, coverUrl: f.coverUrl || null,
      passMark: Number(f.passMark), questionsDrawn: Number(f.questionsDrawn), timeLimitMin: Number(f.timeLimitMin), roleIds: f.roleIds, skillIds: f.skillIds, certCatalogId: Number(f.certCatalogId) || null,
    } });
    setSaved(r.unpublished ? `Saved, and moved back to draft: ${r.problems[0]}` : "Saved.");
    reload();
  });
  return (
    <Card>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextInput label="Title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} error={fe.title} />
        <div className="grid grid-cols-2 gap-3">
          <Select label="Industry" value={f.industry} onChange={(e) => setF({ ...f, industry: e.target.value })} options={industryOptions} />
          <Select label="Level" value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })} options={COURSE_LEVELS.map((l) => ({ value: l, label: LABELS.courseLevel[l] }))} />
        </div>
        <div className="sm:col-span-2"><TextArea label="Summary (what learners will get)" value={f.summary} maxLength={2000} onChange={(e) => setF({ ...f, summary: e.target.value })} error={fe.summary} /></div>
        <div className="space-y-2">
          <Checkbox label="Free course" checked={f.free} onChange={(e) => setF({ ...f, free: e.target.checked })} />
          {!f.free && <TextInput label="Price (₹, GST included)" inputMode="numeric" value={f.priceInr} onChange={(e) => setF({ ...f, priceInr: e.target.value.replace(/\D/g, "") })} error={fe.priceInr} hint="Checkout is not live yet: paid courses can be opened for a person from the Learners tab." />}
        </div>
        <div className="space-y-1">
          <TextInput label="Cover image (optional)" value={f.coverUrl} onChange={(e) => setF({ ...f, coverUrl: e.target.value })} error={fe.coverUrl} />
          <ImagePickButton busy={img.busy} onPick={async ([file]) => { const url = await img.run(() => uploadCourseImage(file)); if (url) setF((x: any) => ({ ...x, coverUrl: url })); }}>Upload cover</ImagePickButton>
          <ErrorText error={img.error} />
        </div>
        <MultiPick label="Suggested for roles" items={(tax?.roles ?? []).filter((r) => !r.industry || r.industry === f.industry)} value={f.roleIds} onChange={(roleIds) => setF({ ...f, roleIds })} hint="The course shows under Suggested for you for people with these roles" />
        <MultiPick label="Skills taught" items={tax?.skills ?? []} value={f.skillIds} onChange={(skillIds) => setF({ ...f, skillIds })} max={20} hint="Suggested to people whose application was rejected for missing one of these skills" />
        <Select label="Counts as certification (optional)" value={f.certCatalogId} onChange={(e) => setF({ ...f, certCatalogId: e.target.value })}
          options={[{ value: "", label: "None" }, ...(tax?.certifications ?? []).filter((x) => x.active !== false).map((x) => ({ value: x.id, label: `${x.name} · ${x.issuer}` }))]}
          hint="Passing adds it to the profile, so jobs that require it accept the learner." />
        <div className="grid grid-cols-3 gap-3 sm:col-span-2">
          <TextInput label="Questions per exam" inputMode="numeric" value={f.questionsDrawn} onChange={(e) => setF({ ...f, questionsDrawn: e.target.value })} error={fe.questionsDrawn} />
          <TextInput label="Time limit (minutes)" inputMode="numeric" value={f.timeLimitMin} onChange={(e) => setF({ ...f, timeLimitMin: e.target.value })} error={fe.timeLimitMin} />
          <TextInput label="Pass mark (%)" inputMode="numeric" value={f.passMark} onChange={(e) => setF({ ...f, passMark: e.target.value })} error={fe.passMark} />
        </div>
      </div>
      <ErrorText error={error} />
      <div className="mt-4 flex items-center gap-3"><Button busy={busy} onClick={save}>Save details</Button>{saved && <span className="text-sm text-muted">{saved}</span>}</div>
    </Card>
  );
}

function ChapterForm({ courseId, chapter, onDone }: { courseId: string; chapter?: any; onDone: () => void }) {
  const [f, setF] = useState({ title: chapter?.title ?? "", body: chapter?.body ?? "" });
  const [view, setView] = useState("write");
  const [yt, setYt] = useState("");
  const { busy, error, run } = useAction();
  const img = useAction();
  const append = (md: string) => setF((x) => ({ ...x, body: `${x.body}${x.body && !x.body.endsWith("\n") ? "\n\n" : ""}${md}\n` }));
  const save = () => run(async () => {
    if (chapter) await api(`/admin/courses/${courseId}/chapters/${chapter.id}`, { method: "PUT", body: f });
    else await api(`/admin/courses/${courseId}/chapters`, { body: f });
    onDone();
  });
  return (
    <div className="space-y-3 rounded-md border border-line bg-canvas p-3">
      <TextInput label="Chapter title" value={f.title} maxLength={200} onChange={(e) => setF({ ...f, title: e.target.value })} error={error?.fields.title} />
      <Tabs tabs={[{ id: "write", label: "Write" }, { id: "preview", label: "Preview" }]} value={view} onChange={setView} />
      {view === "write" ? (
        <>
          <textarea aria-label="Chapter page" value={f.body} maxLength={LIMITS.blogMax} onChange={(e) => setF({ ...f, body: e.target.value })}
            className="min-h-80 w-full rounded-md border border-line bg-white px-3 py-2 font-mono text-sm focus:border-brand-600 focus:outline-none" />
          <div className="flex flex-wrap items-center gap-2">
            <ImagePickButton variant="ghost" busy={img.busy} onPick={async ([file]) => { const url = await img.run(() => uploadCourseImage(file)); if (url) append(`![Describe the image](${url})`); }}>+ Insert image</ImagePickButton>
            <input aria-label="YouTube link" value={yt} onChange={(e) => setYt(e.target.value)} placeholder="Paste a YouTube link" className="w-56 rounded-md border border-line px-2 py-1 text-sm" />
            <Button size="sm" variant="ghost" disabled={!youtubeId(yt)} onClick={() => { append(`[Watch the video](${yt.trim()})`); setYt(""); }}>+ Add video</Button>
          </div>
          <p className="text-xs text-muted">Formatting: <code>## Heading</code>, <code>- list item</code>, <code>**bold**</code>, <code>[link text](https://…)</code>, <code>![image](https://…)</code></p>
        </>
      ) : <div className="min-h-80 rounded-md border border-line bg-white p-4"><h2 className="mb-3 text-xl font-semibold">{f.title || "Untitled"}</h2><Markdown text={f.body || "_Nothing written yet._"} /></div>}
      <ErrorText error={img.error} /><ErrorText error={error} />
      <div className="flex gap-2"><Button busy={busy} onClick={save}>{chapter ? "Save chapter" : "Add chapter"}</Button><Button variant="ghost" onClick={onDone}>Cancel</Button></div>
    </div>
  );
}

function Chapters({ c, reload }: { c: any; reload: () => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  const move = (i: number, d: number) => run(async () => {
    const ids = c.chapters.map((x: any) => x.id);
    [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
    await api(`/admin/courses/${c.id}/chapter-order`, { method: "PUT", body: { chapterIds: ids } });
    reload();
  });
  return (
    <Card title="Chapters" actions={editing !== "new" && <Button size="sm" onClick={() => setEditing("new")}>+ Add chapter</Button>}>
      <p className="mb-3 text-sm text-muted">Each chapter is one page. Learners read them in order and press Next chapter at the bottom. The exam opens after the last one.</p>
      <ErrorText error={error} />
      <ol className="space-y-2">
        {c.chapters.map((ch: any, i: number) => (
          <li key={ch.id}>
            {editing === ch.id ? <ChapterForm courseId={c.id} chapter={ch} onDone={() => { setEditing(null); reload(); }} /> : (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line px-3 py-2 text-sm">
                <span><b>{ch.position}.</b> {ch.title} <span className="text-xs text-muted">· {ch.body.length.toLocaleString("en-IN")} characters{!ch.body.trim() && " · empty"}</span></span>
                <span className="flex gap-1">
                  <Button size="sm" variant="ghost" disabled={i === 0 || busy} onClick={() => move(i, -1)} aria-label="Move up">↑</Button>
                  <Button size="sm" variant="ghost" disabled={i === c.chapters.length - 1 || busy} onClick={() => move(i, 1)} aria-label="Move down">↓</Button>
                  <Button size="sm" variant="ghost" onClick={() => setEditing(ch.id)}>Edit</Button>
                  <Button size="sm" variant="ghost" busy={busy} onClick={() => run(async () => { if (!window.confirm(`Delete "${ch.title}"?`)) return; await api(`/admin/courses/${c.id}/chapters/${ch.id}`, { method: "DELETE" }); reload(); })}>Delete</Button>
                </span>
              </div>
            )}
          </li>
        ))}
      </ol>
      {editing === "new" && <div className="mt-3"><ChapterForm courseId={c.id} onDone={() => { setEditing(null); reload(); }} /></div>}
    </Card>
  );
}

function QuestionForm({ c, q, onDone }: { c: any; q?: any; onDone: () => void }) {
  const [f, setF] = useState({ text: q?.text ?? "", options: q?.options ?? ["", ""], correct: (q?.correct ?? []) as number[], chapterId: q?.chapterId ?? "" });
  const { busy, error, run } = useAction();
  const save = () => run(async () => {
    const body = { text: f.text, options: f.options.map((o: string) => o.trim()), correct: f.correct, chapterId: f.chapterId || null };
    if (q) await api(`/admin/courses/${c.id}/questions/${q.id}`, { method: "PUT", body });
    else await api(`/admin/courses/${c.id}/questions`, { body });
    onDone();
  });
  return (
    <div className="space-y-2 rounded-md border border-line bg-canvas p-3">
      <TextArea label="Question" value={f.text} maxLength={1000} onChange={(e) => setF({ ...f, text: e.target.value })} />
      <p className="text-sm font-medium">Options <span className="font-normal text-muted">(tick the correct one; tick more than one for “choose all that apply”)</span></p>
      {f.options.map((o: string, i: number) => (
        <div key={i} className="flex items-center gap-2">
          <input type="checkbox" aria-label={`Option ${i + 1} is correct`} checked={f.correct.includes(i)} className="accent-brand-600"
            onChange={(e) => setF({ ...f, correct: e.target.checked ? [...f.correct, i] : f.correct.filter((x) => x !== i) })} />
          <input value={o} onChange={(e) => setF({ ...f, options: f.options.map((x: string, k: number) => (k === i ? e.target.value : x)) })} placeholder={`Option ${i + 1}`}
            className="flex-1 rounded-md border border-line bg-white px-2 py-1 text-sm" />
          {f.options.length > 2 && <Button size="sm" variant="ghost" onClick={() => setF({ ...f, options: f.options.filter((_: string, k: number) => k !== i), correct: f.correct.filter((x) => x !== i).map((x) => (x > i ? x - 1 : x)) })}>×</Button>}
        </div>
      ))}
      {f.options.length < LIMITS.courseQuestionOptionsMax && <Button size="sm" variant="ghost" onClick={() => setF({ ...f, options: [...f.options, ""] })}>+ Option</Button>}
      <Select label="About chapter (optional)" value={f.chapterId} onChange={(e) => setF({ ...f, chapterId: e.target.value })} hint="Learners who get it wrong are pointed to this chapter"
        options={[{ value: "", label: "Not linked" }, ...c.chapters.map((ch: any) => ({ value: ch.id, label: `${ch.position}. ${ch.title}` }))]} />
      <ErrorText error={error} />
      <div className="flex gap-2"><Button busy={busy} onClick={save}>{q ? "Save question" : "Add question"}</Button><Button variant="ghost" onClick={onDone}>Cancel</Button></div>
    </div>
  );
}

function Questions({ c, reload }: { c: any; reload: () => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  return (
    <Card title="Exam question bank" actions={editing !== "new" && <Button size="sm" onClick={() => setEditing("new")}>+ Add question</Button>}>
      <p className="mb-3 text-sm text-muted">Each exam draws {c.questionsDrawn} questions at random from this bank and shuffles the options. Learners never see the answers.</p>
      <ErrorText error={error} />
      {editing === "new" && <div className="mb-3"><QuestionForm c={c} onDone={() => { setEditing(null); reload(); }} /></div>}
      <ol className="space-y-2">
        {c.questions.map((q: any, i: number) => (
          <li key={q.id}>
            {editing === q.id ? <QuestionForm c={c} q={q} onDone={() => { setEditing(null); reload(); }} /> : (
              <div className="rounded-md border border-line px-3 py-2 text-sm">
                <div className="flex justify-between gap-2"><b>{i + 1}. {q.text}</b>
                  <span className="flex shrink-0 gap-1"><Button size="sm" variant="ghost" onClick={() => setEditing(q.id)}>Edit</Button>
                    <Button size="sm" variant="ghost" busy={busy} onClick={() => run(async () => { await api(`/admin/courses/${c.id}/questions/${q.id}`, { method: "DELETE" }); reload(); })}>Delete</Button></span></div>
                <ul className="mt-1 grid gap-0.5 sm:grid-cols-2">{q.options.map((o: string, k: number) => <li key={k} className={q.correct.includes(k) ? "font-medium text-green-800" : "text-muted"}>{q.correct.includes(k) ? "✓" : "○"} {o}</li>)}</ul>
              </div>
            )}
          </li>
        ))}
      </ol>
    </Card>
  );
}

function Learners({ c, reload }: { c: any; reload: () => void }) {
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const { busy, error, run } = useAction();
  return (
    <div className="space-y-4">
      <Card title="Numbers">
        <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div><div className="text-2xl font-semibold">{c.stats.learners}</div>enrolled</div>
          <div><div className="text-2xl font-semibold">{c.stats.finishedChapters}</div>finished the chapters</div>
          <div><div className="text-2xl font-semibold">{c.stats.passed}</div>passed</div>
          <div><div className="text-2xl font-semibold">{c.stats.averageScore ?? "–"}{c.stats.averageScore != null && "%"}</div>average exam score</div>
        </div>
      </Card>
      <Card title="Give someone access">
        <p className="mb-2 text-sm text-muted">Opens the course for a person without payment, for example to test a paid course before checkout goes live.</p>
        <div className="flex flex-wrap items-end gap-2">
          <TextInput label="Their account email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button busy={busy} disabled={c.status !== "published"} onClick={() => run(async () => { await api(`/admin/courses/${c.id}/grant`, { body: { email } }); setMsg(`Access given to ${email}.`); setEmail(""); reload(); })}>Give access</Button>
        </div>
        {c.status !== "published" && <p className="mt-1 text-xs text-muted">Publish the course first.</p>}
        {msg && <p className="mt-2 text-sm text-green-800">{msg}</p>}
      </Card>
      <Card title="Badges issued">
        <ErrorText error={error} />
        <ul className="divide-y divide-line text-sm">
          {c.badges.map((b: any) => (
            <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span><Link href={`/people/${b.user.id}`} className="underline">{b.user.name}</Link> · {b.score}% · {fmtDate(b.issuedAt)} · <Link href={`/certificates/${b.verifyCode}`} className="underline">{b.verifyCode}</Link> {b.revoked && <Badge tone="bad">Revoked</Badge>}</span>
              {!b.revoked && <span className="flex items-end gap-1"><TextInput label="" aria-label="Reason" placeholder="Reason to revoke" value={reason} onChange={(e) => setReason(e.target.value)} />
                <Button size="sm" variant="danger" busy={busy} disabled={reason.trim().length < 3} onClick={() => run(async () => { await api(`/admin/course-badges/${b.id}/revoke`, { body: { reason } }); setReason(""); reload(); })}>Revoke</Button></span>}
            </li>
          ))}
          {!c.badges.length && <li className="py-2 text-muted">Nobody has passed yet.</li>}
        </ul>
      </Card>
    </div>
  );
}
