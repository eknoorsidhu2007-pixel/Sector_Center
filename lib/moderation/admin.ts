/**
 * Server-only admin review of reported posts.
 *
 * Reads and resolves reports with the service-role client, which bypasses
 * row-level security, so every caller must check `getAdminUser()` first.
 * Never import this module from a client component.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { createResearchStore } from "../research/persist";
import { createUserClient, getSignedInUser, type SignedInUser } from "../supabase/server";
import { groupReports, isAdminUser, type ReportedPost, type ReportRow, type ReviewDecision } from "./review";

const MAX_OPEN_REPORTS = 500;

/** The signed-in user if they are an admin, otherwise null. */
export async function getAdminUser(): Promise<SignedInUser | null> {
  const supabase = await createUserClient();
  const user = supabase ? await getSignedInUser(supabase) : null;

  return user && isAdminUser(user.id) ? user : null;
}

/** Posts with unresolved reports, auto-hidden ones first. */
export async function listReportQueue(
  client: SupabaseClient = createResearchStore()
): Promise<ReportedPost[]> {
  const { data, error } = await client
    .from("post_reports")
    .select(
      "post_id, reason, created_at, post:posts(body, status, created_at, author:profiles!posts_author_id_fkey(handle))"
    )
    .is("resolved_at", null)
    .order("created_at", { ascending: false })
    .limit(MAX_OPEN_REPORTS)
    .returns<ReportRow[]>();

  if (error) {
    throw new Error(`Failed to read reports: ${error.message}`);
  }

  return groupReports(data ?? []);
}

export async function reviewReportedPost(
  postId: string,
  decision: ReviewDecision,
  client: SupabaseClient = createResearchStore()
): Promise<void> {
  const { error } = await client.rpc("review_post_reports", {
    target_post: postId,
    decision,
  });

  if (error) {
    throw new Error(`Failed to review post: ${error.message}`);
  }
}
