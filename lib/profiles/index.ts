/**
 * Public profiles, handles and the age gate in front of posting.
 *
 * Queries run through the caller's Supabase client, so row-level security
 * applies. Handles can only be set through the `set_handle` database
 * function, which records the birth year and refuses under-13s.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

const HANDLE_PATTERN = /^[a-z0-9_]{3,20}$/;
const OLDEST_BIRTH_YEAR_SPAN = 120;

export type ProfileStatus = "active" | "muted" | "banned";

export interface PublicProfile {
  id: string;
  handle: string;
  displayName: string | null;
  isPrivate: boolean;
  status: ProfileStatus;
  createdAt: string;
}

/**
 * Whether the signed-in user can post, and if not, what is missing.
 * "refused" is the permanent under-13 answer; "suspended" covers muted and
 * banned accounts.
 */
export type PostingState =
  | { kind: "needs-setup"; handle: string | null; needsBirthYear: boolean }
  | { kind: "refused" }
  | { kind: "suspended" }
  | { kind: "ready"; handle: string };

/** Statuses returned by the `set_handle` database function. */
export type SetHandleResult =
  | "ok"
  | "under_13"
  | "invalid_handle"
  | "invalid_birth_year"
  | "handle_taken"
  | "signed_out";

const SET_HANDLE_RESULTS: readonly SetHandleResult[] = [
  "ok",
  "under_13",
  "invalid_handle",
  "invalid_birth_year",
  "handle_taken",
  "signed_out",
];

export interface SetHandleResponse {
  handle: string;
}

export interface PrivacyResponse {
  isPrivate: boolean;
}

interface ProfileRow {
  id: string;
  handle: string | null;
  display_name: string | null;
  is_private: boolean;
  status: ProfileStatus;
  created_at: string;
}

/** Accepts "@Name" or "name"; null unless it is a valid handle. */
export function normalizeHandle(input: string | null | undefined): string | null {
  if (!input) {
    return null;
  }

  const candidate = input.trim().replace(/^@/, "").toLowerCase();

  return HANDLE_PATTERN.test(candidate) ? candidate : null;
}

/** A whole-number year no later than this one and at most 120 years ago. */
export function parseBirthYear(value: unknown, now: Date = new Date()): number | null {
  const year = typeof value === "string" && /^\d{4}$/.test(value.trim()) ? Number(value) : value;
  const thisYear = now.getUTCFullYear();

  if (
    typeof year !== "number" ||
    !Number.isInteger(year) ||
    year > thisYear ||
    year < thisYear - OLDEST_BIRTH_YEAR_SPAN
  ) {
    return null;
  }

  return year;
}

export function postingStateFrom(
  profile: { handle: string | null; status: ProfileStatus } | null,
  ageCheck: { passed: boolean } | null
): PostingState {
  if (ageCheck && !ageCheck.passed) {
    return { kind: "refused" };
  }

  if (profile && profile.status !== "active") {
    return { kind: "suspended" };
  }

  const handle = profile?.handle ?? null;

  if (!ageCheck || !handle) {
    return { kind: "needs-setup", handle, needsBirthYear: !ageCheck };
  }

  return { kind: "ready", handle };
}

export async function getPostingState(
  client: SupabaseClient,
  userId: string
): Promise<PostingState> {
  const [profile, ageCheck] = await Promise.all([
    client
      .from("profiles")
      .select("handle, status")
      .eq("id", userId)
      .maybeSingle<{ handle: string | null; status: ProfileStatus }>(),
    client
      .from("age_checks")
      .select("passed")
      .eq("user_id", userId)
      .maybeSingle<{ passed: boolean }>(),
  ]);

  if (profile.error) {
    throw new Error(`Failed to read profile: ${profile.error.message}`);
  }

  if (ageCheck.error) {
    throw new Error(`Failed to read age check: ${ageCheck.error.message}`);
  }

  return postingStateFrom(profile.data, ageCheck.data);
}

export async function getProfileByHandle(
  client: SupabaseClient,
  handle: string
): Promise<PublicProfile | null> {
  const { data, error } = await client
    .from("profiles")
    .select("id, handle, display_name, is_private, status, created_at")
    .eq("handle", handle)
    .maybeSingle<ProfileRow>();

  if (error) {
    throw new Error(`Failed to read profile: ${error.message}`);
  }

  if (!data?.handle) {
    return null;
  }

  return {
    id: data.id,
    handle: data.handle,
    displayName: data.display_name,
    isPrivate: data.is_private,
    status: data.status,
    createdAt: data.created_at,
  };
}

export async function setHandle(
  client: SupabaseClient,
  handle: string,
  birthYear: number | null
): Promise<SetHandleResult> {
  const { data, error } = await client.rpc("set_handle", {
    new_handle: handle,
    birth_year: birthYear,
  });

  if (error) {
    throw new Error(`Failed to set handle: ${error.message}`);
  }

  if (!SET_HANDLE_RESULTS.includes(data as SetHandleResult)) {
    throw new Error(`Unexpected set_handle result: ${String(data)}`);
  }

  return data as SetHandleResult;
}

export async function setProfilePrivacy(
  client: SupabaseClient,
  userId: string,
  isPrivate: boolean
): Promise<void> {
  const { error } = await client
    .from("profiles")
    .update({ is_private: isPrivate })
    .eq("id", userId);

  if (error) {
    throw new Error(`Failed to update privacy: ${error.message}`);
  }
}
