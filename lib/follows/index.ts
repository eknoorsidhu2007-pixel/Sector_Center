/**
 * Company follows. All queries run through the signed-in user's Supabase
 * client, so row-level security limits them to that user's rows; the
 * explicit `user_id` filters are for clarity and index use, not security.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

export type FollowKind = "watching" | "holding";

export const FOLLOW_KINDS: readonly FollowKind[] = ["watching", "holding"];

/** Generous for a personal watchlist, small enough to keep the feed query cheap. */
export const MAX_FOLLOWS_PER_USER = 200;

export interface Follow {
  ticker: string;
  kind: FollowKind;
  createdAt: string;
}

export interface FollowListResponse {
  follows: Follow[];
}

/**
 * GET /api/follows/[symbol] answers signed-out visitors too, so the Follow
 * button can show a sign-in prompt without a second request.
 */
export interface FollowStateResponse {
  /** False when Supabase auth is not configured on this deployment. */
  available: boolean;
  signedIn: boolean;
  follow: Follow | null;
}

interface FollowRow {
  ticker: string;
  kind: FollowKind;
  created_at: string;
}

export class FollowLimitError extends Error {
  constructor() {
    super(`You can follow up to ${MAX_FOLLOWS_PER_USER} companies`);
  }
}

export function isFollowKind(value: unknown): value is FollowKind {
  return value === "watching" || value === "holding";
}

function toFollow(row: FollowRow): Follow {
  return { ticker: row.ticker, kind: row.kind, createdAt: row.created_at };
}

export async function listFollows(
  client: SupabaseClient,
  userId: string
): Promise<Follow[]> {
  const { data, error } = await client
    .from("follows")
    .select("ticker, kind, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .returns<FollowRow[]>();

  if (error) {
    throw new Error(`Failed to list follows: ${error.message}`);
  }

  return (data ?? []).map(toFollow);
}

export async function getFollow(
  client: SupabaseClient,
  userId: string,
  ticker: string
): Promise<Follow | null> {
  const { data, error } = await client
    .from("follows")
    .select("ticker, kind, created_at")
    .eq("user_id", userId)
    .eq("ticker", ticker)
    .maybeSingle<FollowRow>();

  if (error) {
    throw new Error(`Failed to read follow: ${error.message}`);
  }

  return data ? toFollow(data) : null;
}

/** Follows a company, or switches an existing follow between watching and holding. */
export async function setFollow(
  client: SupabaseClient,
  userId: string,
  ticker: string,
  kind: FollowKind
): Promise<Follow> {
  const existing = await getFollow(client, userId, ticker);

  if (!existing) {
    const { count, error: countError } = await client
      .from("follows")
      .select("ticker", { count: "exact", head: true })
      .eq("user_id", userId);

    if (countError) {
      throw new Error(`Failed to count follows: ${countError.message}`);
    }

    if ((count ?? 0) >= MAX_FOLLOWS_PER_USER) {
      throw new FollowLimitError();
    }
  }

  const { data, error } = await client
    .from("follows")
    .upsert({ user_id: userId, ticker, kind }, { onConflict: "user_id,ticker" })
    .select("ticker, kind, created_at")
    .single<FollowRow>();

  if (error) {
    throw new Error(`Failed to save follow: ${error.message}`);
  }

  return toFollow(data);
}

export async function removeFollow(
  client: SupabaseClient,
  userId: string,
  ticker: string
): Promise<void> {
  const { error } = await client
    .from("follows")
    .delete()
    .eq("user_id", userId)
    .eq("ticker", ticker);

  if (error) {
    throw new Error(`Failed to remove follow: ${error.message}`);
  }
}
