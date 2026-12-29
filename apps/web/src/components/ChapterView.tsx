"use client";
import Link from "next/link";
import { idFrom } from "@/lib/links";
import { useParams, useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useAction, useApi } from "@/lib/hooks";
import { Markdown } from "@/components/posts";
import { Alert, Button, ButtonLink, ErrorText, Loading } from "@/components/ui";

/** One chapter = one page, with Next chapter at the bottom (Ritwick, 17 Dec). */
export function ChapterView() {
  const { id: param, position } = useParams<{ id: string; position: string }>();
  const id = idFrom(param);
  const router = useRouter();
  const { data: ch, error } = useApi<any>(`/courses/${id}/chapters/${position}`);
  const { busy, error: actErr, run } = useAction();
  if (error) return <div className="mx-auto max-w-3xl space-y-3"><Alert tone="warn">{error.message}</Alert><Link href={`/courses/${id}`} className="text-sm underline">Back to the course</Link></div>;
  if (!ch) return <Loading />;
  const next = () => run(async () => {
    const r = await api<any>(`/courses/${id}/chapters/${ch.position}/done`, { method: "POST" });
    router.push(r.nextPosition ? `/courses/${id}/chapters/${r.nextPosition}` : `/courses/${id}/exam`);
  });
  return (
    <article className="mx-auto max-w-3xl">
      <div className="mb-2 flex items-center justify-between text-sm text-muted">
        <Link href={`/courses/${id}`} className="hover:underline">← {ch.course.title}</Link>
        <span>Chapter {ch.position} of {ch.total}</span>
      </div>
      <div className="mb-4 h-1.5 overflow-hidden rounded-full bg-line" aria-hidden><div className="h-full bg-brand-600" style={{ width: `${(ch.position / ch.total) * 100}%` }} /></div>
      <div className="rounded-lg border border-line bg-white p-6 shadow-sm sm:p-8">
        <h1 className="mb-4 text-2xl font-semibold text-brand-800">{ch.title}</h1>
        <Markdown text={ch.body} />
      </div>
      <ErrorText error={actErr} />
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        {ch.previousPosition ? <ButtonLink variant="secondary" href={`/courses/${id}/chapters/${ch.previousPosition}`}>← Previous chapter</ButtonLink> : <span />}
        {ch.enrolled
          ? <Button busy={busy} onClick={next}>{ch.nextPosition ? "Next chapter →" : "Finish and go to the exam →"}</Button>
          : <ButtonLink href={`/courses/${id}`}>Start the course to continue</ButtonLink>}
      </div>
    </article>
  );
}
