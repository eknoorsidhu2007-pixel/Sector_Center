"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

import { formatAbsoluteTime, formatRelativeTime } from "@/lib/format";
import { REPORT_REASONS, type ReportReason } from "@/lib/moderation";
import type { Post, PostResponse, PostStatus } from "@/lib/posts/types";

import PostBody from "./PostBody";
import PostEditor from "./PostEditor";
import { requestJson } from "./request";

interface PostCardProps {
  post: Post;
  titleId: string;
  signedIn: boolean;
  onDeleted: (postId: string) => void;
  onBlocked: (handle: string) => void;
}

type Panel = "none" | "edit" | "delete" | "report" | "block";

/** Shown only to the author, since nobody else can see these posts. */
const STATUS_NOTES: Record<Exclude<PostStatus, "visible">, string> = {
  hidden: "Hidden from others after several reports. A moderator will review it.",
  removed: "Removed by a moderator. Only you can see it.",
};

const ACTION = "font-medium hover:underline disabled:opacity-60";
const SECONDARY_BUTTON =
  "rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium disabled:opacity-60 dark:border-zinc-700";
const PRIMARY_BUTTON =
  "rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900";

/** One user post, with edit and delete for its author and report and block for everyone else. */
export default function PostCard({ post: initial, titleId, signedIn, onDeleted, onBlocked }: PostCardProps) {
  const [post, setPost] = useState(initial);
  const [panel, setPanel] = useState<Panel>("none");
  const [reason, setReason] = useState<ReportReason>("spam");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const { author } = post;
  const postUrl = `/api/posts/${encodeURIComponent(post.id)}`;

  function open(next: Panel) {
    setPanel(next);
    setError(null);
    setNotice(null);
  }

  async function saveEdit(body: string): Promise<string | null> {
    const result = await requestJson<PostResponse>(postUrl, "PATCH", { body });

    if (!result.ok) {
      return result.error;
    }

    setPost(result.data.post);
    setPanel("none");
    return null;
  }

  async function run(action: () => Promise<{ ok: true } | { ok: false; error: string }>) {
    setBusy(true);
    setError(null);

    const result = await action();

    setBusy(false);

    if (!result.ok) {
      setError(result.error);
    }

    return result.ok;
  }

  async function confirmDelete() {
    if (await run(() => requestJson(postUrl, "DELETE"))) {
      onDeleted(post.id);
    }
  }

  async function submitReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (await run(() => requestJson(`${postUrl}/report`, "POST", { reason }))) {
      setPanel("none");
      setNotice("Thanks for the report. A moderator will take a look.");
    }
  }

  async function confirmBlock() {
    if (await run(() => requestJson(`/api/blocks/${encodeURIComponent(author.handle)}`, "PUT"))) {
      onBlocked(author.handle);
    }
  }

  return (
    <>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <Link href={`/u/${encodeURIComponent(author.handle)}`} className="min-w-0 truncate">
          {author.displayName && <span className="font-semibold">{author.displayName} </span>}
          <span className={author.displayName ? "text-zinc-500 dark:text-zinc-400" : "font-semibold"}>
            @{author.handle}
          </span>
        </Link>

        {/* Relative and local times differ between server and browser render. */}
        <time
          dateTime={post.createdAt}
          title={formatAbsoluteTime(post.createdAt)}
          suppressHydrationWarning
          className="shrink-0 text-xs text-zinc-500 dark:text-zinc-400"
        >
          {formatRelativeTime(post.createdAt)}
        </time>
      </div>

      <h2 id={titleId} className="mt-2 text-xs uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
        Community post<span className="sr-only"> by @{author.handle}</span>
        {post.editedAt && " · Edited"}
      </h2>

      {post.status !== "visible" && (
        <p className="mt-1 text-xs font-medium text-zinc-600 dark:text-zinc-300">
          {STATUS_NOTES[post.status]}
        </p>
      )}

      {panel === "edit" ? (
        <div className="mt-2">
          <PostEditor
            id={`${titleId}-edit`}
            label="Edit post"
            initialBody={post.body}
            submitLabel="Save"
            onSubmit={saveEdit}
            onCancel={() => open("none")}
          />
        </div>
      ) : (
        <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-zinc-800 dark:text-zinc-200">
          <PostBody body={post.body} tickers={post.tickers} />
        </p>
      )}

      {panel === "none" && (post.isOwn || signedIn) && (
        <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-zinc-500 dark:text-zinc-400">
          {post.isOwn ? (
            <>
              <button type="button" onClick={() => open("edit")} className={ACTION}>
                Edit
              </button>
              <button type="button" onClick={() => open("delete")} className={ACTION}>
                Delete
              </button>
            </>
          ) : (
            <>
              {!notice && (
                <button type="button" onClick={() => open("report")} className={ACTION}>
                  Report
                </button>
              )}
              <button type="button" onClick={() => open("block")} className={ACTION}>
                Block @{author.handle}
              </button>
            </>
          )}
        </div>
      )}

      {panel === "delete" && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <span>Delete this post?</span>
          <button type="button" onClick={confirmDelete} disabled={busy} className={PRIMARY_BUTTON}>
            Delete
          </button>
          <button type="button" onClick={() => open("none")} disabled={busy} className={SECONDARY_BUTTON}>
            Cancel
          </button>
        </div>
      )}

      {panel === "block" && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <span>Block @{author.handle}? Neither of you will see the other&apos;s posts.</span>
          <button type="button" onClick={confirmBlock} disabled={busy} className={PRIMARY_BUTTON}>
            Block
          </button>
          <button type="button" onClick={() => open("none")} disabled={busy} className={SECONDARY_BUTTON}>
            Cancel
          </button>
        </div>
      )}

      {panel === "report" && (
        <form onSubmit={submitReport} className="mt-2 space-y-2 text-sm">
          <fieldset>
            <legend className="font-medium">Why are you reporting this post?</legend>
            <div className="mt-1 space-y-1">
              {REPORT_REASONS.map((option) => (
                <label key={option.value} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name={`${titleId}-reason`}
                    value={option.value}
                    checked={reason === option.value}
                    onChange={() => setReason(option.value)}
                  />
                  {option.label}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className={PRIMARY_BUTTON}>
              Send report
            </button>
            <button type="button" onClick={() => open("none")} disabled={busy} className={SECONDARY_BUTTON}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {notice && (
        <p role="status" className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
          {notice}
        </p>
      )}

      {error && (
        <p role="alert" className="mt-2 text-sm text-red-600">
          {error}
        </p>
      )}
    </>
  );
}
