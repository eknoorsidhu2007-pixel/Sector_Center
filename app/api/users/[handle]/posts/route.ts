import { NextResponse } from "next/server";

import { apiError } from "@/lib/api";
import { decodeCursor, FIRST_PROFILE_PAGE, getProfilePostsPage } from "@/lib/feed";
import type { FeedPage } from "@/lib/feed/types";
import { getProfileByHandle, normalizeHandle } from "@/lib/profiles";
import { createUserClient, getSignedInUser } from "@/lib/supabase/server";
import type { ApiErrorResponse } from "@/lib/types";

/**
 * One page of a user's post history, newest first.
 *
 *   /api/users/<handle>/posts                  -> first page
 *   /api/users/<handle>/posts?cursor=<opaque>  -> the page after it
 *
 * Row-level security decides what the viewer sees, so a private profile
 * returns its posts only to its owner.
 */

type RouteContext = { params: Promise<{ handle: string }> };

export async function GET(
  request: Request,
  context: RouteContext
): Promise<NextResponse<FeedPage | ApiErrorResponse>> {
  const handle = normalizeHandle((await context.params).handle);

  if (!handle) {
    return apiError("User not found", 404);
  }

  const rawCursor = new URL(request.url).searchParams.get("cursor");
  const cursor = rawCursor ? decodeCursor(rawCursor) : FIRST_PROFILE_PAGE;

  if (!cursor) {
    return apiError("Invalid cursor", 400);
  }

  const supabase = await createUserClient();

  if (!supabase) {
    return apiError("Profiles are unavailable", 503);
  }

  try {
    const [profile, viewer] = await Promise.all([
      getProfileByHandle(supabase, handle),
      getSignedInUser(supabase),
    ]);

    if (!profile) {
      return apiError("User not found", 404);
    }

    const page = await getProfilePostsPage(supabase, viewer?.id ?? null, profile.id, cursor);

    return NextResponse.json(page, {
      // Depends on the session cookie, so it must never sit in a shared cache.
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error(`Posts for @${handle} failed to load:`, error);
    return apiError("Posts are unavailable right now", 503);
  }
}
