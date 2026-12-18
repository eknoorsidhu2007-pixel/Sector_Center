"use client";

import type { Post, PostResponse } from "@/lib/posts/types";

import PostEditor from "./PostEditor";
import { requestJson } from "./request";

interface PostComposerProps {
  handle: string;
  onPosted: (post: Post) => void;
}

/** New-post box at the top of the feed, for users who passed the age gate and chose a handle. */
export default function PostComposer({ handle, onPosted }: PostComposerProps) {
  async function publish(body: string): Promise<string | null> {
    const result = await requestJson<PostResponse>("/api/posts", "POST", { body });

    if (!result.ok) {
      return result.error;
    }

    onPosted(result.data.post);
    return null;
  }

  return (
    <div className="border-b border-zinc-200 py-4 dark:border-zinc-800">
      <PostEditor
        id="new-post"
        label={`Post as @${handle}`}
        showLabel
        hint="Text and links only. Tag companies with cashtags like $AAPL."
        submitLabel="Post"
        onSubmit={publish}
        clearOnSuccess
      />
    </div>
  );
}
