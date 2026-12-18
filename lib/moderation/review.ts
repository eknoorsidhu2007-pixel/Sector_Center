/**
 * Pure pieces of the admin review queue, kept apart from the service-role
 * queries in `admin.ts` so they can be tested without a database.
 */

import type { PostStatus } from "../posts/types";
import { isUuid } from "../validation";
import { REPORT_REASONS, type ReportReason } from "./index";

export type ReviewDecision = "keep" | "remove";

export interface ReportRow {
  post_id: string;
  reason: ReportReason;
  created_at: string;
  post: {
    body: string;
    status: PostStatus;
    created_at: string;
    author: { handle: string | null } | null;
  } | null;
}

export interface ReportedPost {
  postId: string;
  body: string;
  status: PostStatus;
  postedAt: string;
  authorHandle: string | null;
  openReports: number;
  latestReportAt: string;
  /** Non-zero counts only, in REPORT_REASONS order. */
  reasons: { reason: ReportReason; label: string; count: number }[];
}

export function isReviewDecision(value: unknown): value is ReviewDecision {
  return value === "keep" || value === "remove";
}

/**
 * Admins are listed by Supabase user id in SECTOR_ADMIN_USER_IDS, comma
 * separated. Ids rather than emails, because a user can change their email.
 */
export function isAdminUser(
  userId: string,
  configured: string | undefined = process.env.SECTOR_ADMIN_USER_IDS
): boolean {
  if (!configured) {
    return false;
  }

  return configured
    .split(",")
    .map((id) => id.trim().toLowerCase())
    .some((id) => isUuid(id) && id === userId);
}

/** One entry per reported post: auto-hidden first, then most reported, then most recent. */
export function groupReports(rows: readonly ReportRow[]): ReportedPost[] {
  const byPost = new Map<string, { rows: ReportRow[]; post: NonNullable<ReportRow["post"]> }>();

  for (const row of rows) {
    if (!row.post) {
      continue;
    }

    const entry = byPost.get(row.post_id) ?? { rows: [], post: row.post };
    entry.rows.push(row);
    byPost.set(row.post_id, entry);
  }

  const grouped = [...byPost].map(([postId, { rows: reports, post }]): ReportedPost => {
    const latestReportAt = reports
      .map((report) => report.created_at)
      .reduce((latest, at) => (Date.parse(at) > Date.parse(latest) ? at : latest));

    return {
      postId,
      body: post.body,
      status: post.status,
      postedAt: post.created_at,
      authorHandle: post.author?.handle ?? null,
      openReports: reports.length,
      latestReportAt,
      reasons: REPORT_REASONS.map(({ value, label }) => ({
        reason: value,
        label,
        count: reports.filter((report) => report.reason === value).length,
      })).filter((reason) => reason.count > 0),
    };
  });

  return grouped.sort(
    (a, b) =>
      Number(b.status === "hidden") - Number(a.status === "hidden") ||
      b.openReports - a.openReports ||
      Date.parse(b.latestReportAt) - Date.parse(a.latestReportAt)
  );
}
