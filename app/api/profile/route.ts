import { NextResponse } from "next/server";

import { apiError, readJsonObject, requireUser } from "@/lib/api";
import {
  normalizeHandle,
  parseBirthYear,
  setHandle,
  setProfilePrivacy,
  type PrivacyResponse,
  type SetHandleResponse,
} from "@/lib/profiles";
import type { ApiErrorResponse } from "@/lib/types";

/**
 * The signed-in user's posting profile.
 *
 *   POST  /api/profile  {"handle":"value_investor","birthYear":1990}
 *   PATCH /api/profile  {"isPrivate":true}
 *
 * POST runs the age gate in the database on the first call; birthYear is
 * ignored once a year is on file. Under 13 is refused for good.
 */

export async function POST(
  request: Request
): Promise<NextResponse<SetHandleResponse | ApiErrorResponse>> {
  const json = await readJsonObject(request);

  if ("response" in json) {
    return json.response;
  }

  const handle = normalizeHandle(
    typeof json.body.handle === "string" ? json.body.handle : null
  );

  if (!handle) {
    return apiError("Handles are 3-20 letters, numbers or underscores", 400);
  }

  const rawYear = json.body.birthYear;
  const birthYear = rawYear === undefined || rawYear === null ? null : parseBirthYear(rawYear);

  if (rawYear !== undefined && rawYear !== null && birthYear === null) {
    return apiError("Enter a valid birth year", 400);
  }

  const session = await requireUser("Sign in to choose a handle");

  if ("response" in session) {
    return session.response;
  }

  try {
    const result = await setHandle(session.supabase, handle, birthYear);

    switch (result) {
      case "ok":
        return NextResponse.json({ handle });
      case "under_13":
        return apiError("Sorry, you're not eligible to post on Sector Center.", 403);
      case "handle_taken":
        return apiError(`@${handle} is taken. Try another handle.`, 409);
      case "invalid_birth_year":
        return apiError("Enter a valid birth year", 400);
      case "invalid_handle":
        return apiError("Handles are 3-20 letters, numbers or underscores", 400);
      case "signed_out":
        return apiError("Sign in to choose a handle", 401);
    }
  } catch (cause) {
    console.error("Setting handle failed:", cause);
    return apiError("Couldn't save your handle", 500);
  }
}

export async function PATCH(
  request: Request
): Promise<NextResponse<PrivacyResponse | ApiErrorResponse>> {
  const json = await readJsonObject(request);

  if ("response" in json) {
    return json.response;
  }

  const { isPrivate } = json.body;

  if (typeof isPrivate !== "boolean") {
    return apiError("isPrivate must be true or false", 400);
  }

  const session = await requireUser("Sign in to change your profile");

  if ("response" in session) {
    return session.response;
  }

  try {
    await setProfilePrivacy(session.supabase, session.user.id, isPrivate);
    return NextResponse.json({ isPrivate });
  } catch (cause) {
    console.error("Updating privacy failed:", cause);
    return apiError("Couldn't update your profile", 500);
  }
}
