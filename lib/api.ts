/**
 * Small helpers shared by route handlers that act for a signed-in user.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

import { createUserClient, getSignedInUser, type SignedInUser } from "./supabase/server";
import type { ApiErrorResponse } from "./types";

export function apiError(message: string, status: number): NextResponse<ApiErrorResponse> {
  return NextResponse.json({ error: message }, { status });
}

/**
 * Reads a JSON object body. Requiring JSON means a plain cross-site form
 * post cannot reach the route.
 */
export async function readJsonObject(
  request: Request
): Promise<{ body: Record<string, unknown> } | { response: NextResponse<ApiErrorResponse> }> {
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return { response: apiError("Expected a JSON body", 415) };
  }

  try {
    const body: unknown = await request.json();

    if (typeof body === "object" && body !== null && !Array.isArray(body)) {
      return { body: body as Record<string, unknown> };
    }
  } catch {
    // Falls through to the same error as a non-object body.
  }

  return { response: apiError("Expected a JSON body", 400) };
}

export interface UserSession {
  supabase: SupabaseClient;
  user: SignedInUser;
}

/** The signed-in user's session, or the error response to send instead. */
export async function requireUser(
  signedOutMessage: string
): Promise<UserSession | { response: NextResponse<ApiErrorResponse> }> {
  const supabase = await createUserClient();

  if (!supabase) {
    return { response: apiError("Sign-in is not configured", 503) };
  }

  const user = await getSignedInUser(supabase);

  if (!user) {
    return { response: apiError(signedOutMessage, 401) };
  }

  return { supabase, user };
}
