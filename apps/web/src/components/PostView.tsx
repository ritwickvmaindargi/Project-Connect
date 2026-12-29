"use client";
import Link from "next/link";
import { idFrom } from "@/lib/links";
import { useParams, useRouter } from "next/navigation";
import { useApi } from "@/lib/hooks";
import { Alert, Loading } from "@/components/ui";
import { Comments, PostCard } from "@/components/posts";

export function PostView() {
  const id = idFrom(useParams<{ id: string }>().id);
  const router = useRouter();
  const { data: post, error, reload } = useApi<any>(`/posts/${id}`);
  if (error) return <Alert tone="bad">{error.status === 404 ? "This post is not available. It may have been deleted." : error.message}</Alert>;
  if (!post) return <Loading />;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href="/" className="text-sm text-brand-700 underline">← Back to feed</Link>
      {post.status === "draft" && <Alert tone="warn">This is a draft. Only your company&apos;s posters can see it. <Link href={`/companies/${post.author.id}/blogs/${post.id}`} className="underline">Edit and publish</Link></Alert>}
      <PostCard post={post} full onChanged={() => (post.canDelete ? router.push("/") : reload())} />
      {post.status === "published" && <Comments post={post} />}
    </div>
  );
}
