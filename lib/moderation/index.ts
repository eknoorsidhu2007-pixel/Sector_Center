/**
 * Reports and blocks, made by signed-in users through their own Supabase
 * client. Row-level security limits both to the user's own rows; the
 * database counts reports and hides a post at three.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

export type ReportReason = "spam" | "scam" | "abuse" | "other";

export const REPORT_REASONS: readonly { value: ReportReason; label: string }[] = [
  { value: "spam", label: "Spam" },
  { value: "scam", label: "Scam or pump-and-dump" },
  { value: "abuse", label: "Harassment or hate" },
  { value: "other", label: "Something else" },
];

export interface ReportResponse {
  reported: true;
}

export interface BlockResponse {
  blocked: boolean;
}

/** The post does not exist, is not visible to the reporter, or is their own. */
export class ReportNotAllowedError extends Error {
  constructor() {
    super("This post can't be reported");
  }
}

export function isReportReason(value: unknown): value is ReportReason {
  return REPORT_REASONS.some((reason) => reason.value === value);
}

/** Reporting the same post twice is treated as success. */
export async function reportPost(
  client: SupabaseClient,
  userId: string,
  postId: string,
  reason: ReportReason
): Promise<void> {
  const { error } = await client
    .from("post_reports")
    .insert({ post_id: postId, reporter_id: userId, reason });

  if (!error || error.code === "23505") {
    return;
  }

  // 42501: the insert policy refused it. 23503: no such post.
  if (error.code === "42501" || error.code === "23503") {
    throw new ReportNotAllowedError();
  }

  throw new Error(`Failed to report post: ${error.message}`);
}

export async function isBlocking(
  client: SupabaseClient,
  userId: string,
  targetId: string
): Promise<boolean> {
  const { data, error } = await client
    .from("user_blocks")
    .select("blocked_id")
    .eq("blocker_id", userId)
    .eq("blocked_id", targetId)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to read block: ${error.message}`);
  }

  return data !== null;
}

/** Blocking someone already blocked is treated as success. */
export async function setBlocked(
  client: SupabaseClient,
  userId: string,
  targetId: string,
  blocked: boolean
): Promise<void> {
  const { error } = blocked
    ? await client.from("user_blocks").insert({ blocker_id: userId, blocked_id: targetId })
    : await client
        .from("user_blocks")
        .delete()
        .eq("blocker_id", userId)
        .eq("blocked_id", targetId);

  // 23505: already blocked.
  if (error && error.code !== "23505") {
    throw new Error(`Failed to ${blocked ? "block" : "unblock"} user: ${error.message}`);
  }
}
