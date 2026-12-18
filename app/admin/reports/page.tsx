import type { Metadata } from "next";
import Link from "next/link";
import { notFound, unstable_rethrow } from "next/navigation";

import { formatAbsoluteTime } from "@/lib/format";
import { getAdminUser, listReportQueue } from "@/lib/moderation/admin";
import type { ReportedPost } from "@/lib/moderation/review";

import { reviewPost } from "./actions";

export const metadata: Metadata = {
  title: "Reports | Sector Center",
  robots: { index: false },
};

const STATUS_LABELS: Record<ReportedPost["status"], string> = {
  visible: "Visible",
  hidden: "Auto-hidden",
  removed: "Removed",
};

async function loadQueue(): Promise<ReportedPost[] | null> {
  try {
    return await listReportQueue();
  } catch (error) {
    unstable_rethrow(error);
    console.error("Report queue failed to load:", error);
    return null;
  }
}

function ReportedPostItem({ post }: { post: ReportedPost }) {
  const reports = post.openReports === 1 ? "report" : "reports";

  return (
    <li className="border-b border-zinc-200 py-4 dark:border-zinc-800">
      <div className="flex flex-wrap items-baseline justify-between gap-3 text-sm">
        {post.authorHandle ? (
          <Link
            href={`/u/${encodeURIComponent(post.authorHandle)}`}
            className="font-semibold hover:underline"
          >
            @{post.authorHandle}
          </Link>
        ) : (
          <span className="font-semibold">Unknown author</span>
        )}
        <span className="text-xs text-zinc-500 dark:text-zinc-400">
          Posted {formatAbsoluteTime(post.postedAt)}
        </span>
      </div>

      <p className="mt-2 text-xs uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
        {STATUS_LABELS[post.status]} · {post.openReports} open {reports} · latest{" "}
        {formatAbsoluteTime(post.latestReportAt)}
      </p>
      <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-zinc-800 dark:text-zinc-200">
        {post.body}
      </p>
      <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
        {post.reasons.map((reason) => `${reason.label}: ${reason.count}`).join(" · ")}
      </p>

      <form action={reviewPost} className="mt-3 flex flex-wrap gap-2">
        <input type="hidden" name="postId" value={post.postId} />
        <button
          type="submit"
          name="decision"
          value="keep"
          className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium dark:border-zinc-700"
        >
          Keep visible
        </button>
        <button
          type="submit"
          name="decision"
          value="remove"
          className="rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
        >
          Remove post
        </button>
      </form>
    </li>
  );
}

/** Reported posts awaiting review. Only users listed in SECTOR_ADMIN_USER_IDS can see it. */
export default async function AdminReportsPage() {
  if (!(await getAdminUser())) {
    notFound();
  }

  const queue = await loadQueue();

  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-6">
      <h1 className="text-xl font-semibold tracking-tight">Reported posts</h1>
      <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
        Posts hide automatically at three reports. Keep visible restores a post and clears its
        reports; remove takes it down for everyone but its author.
      </p>

      {queue === null ? (
        <p role="alert" className="mt-4 text-sm text-red-600">
          The report queue is unavailable right now. Try again in a moment.
        </p>
      ) : queue.length === 0 ? (
        <p className="py-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
          No open reports.
        </p>
      ) : (
        <ul>
          {queue.map((post) => (
            <ReportedPostItem key={post.postId} post={post} />
          ))}
        </ul>
      )}
    </main>
  );
}
