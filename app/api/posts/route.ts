import { NextResponse } from "next/server";

import { apiError, readJsonObject, requireUser } from "@/lib/api";
import { createPost, PostingNotAllowedError, PostRateLimitError } from "@/lib/posts";
import { validatePostBody } from "@/lib/posts/text";
import type { PostResponse } from "@/lib/posts/types";
import type { ApiErrorResponse } from "@/lib/types";

/**
 * Publish a post as the signed-in user.
 *
 *   POST /api/posts  {"body":"Watching $AAPL into earnings"}
 *
 * The database enforces the age gate (403) and 10 posts an hour (429).
 */
export async function POST(
  request: Request
): Promise<NextResponse<PostResponse | ApiErrorResponse>> {
  const json = await readJsonObject(request);

  if ("response" in json) {
    return json.response;
  }

  const validation = validatePostBody(json.body.body);

  if (!validation.ok) {
    return apiError(validation.error, 400);
  }

  const session = await requireUser("Sign in to post");

  if ("response" in session) {
    return session.response;
  }

  try {
    const post = await createPost(session.supabase, session.user.id, validation.body);
    return NextResponse.json({ post }, { status: 201 });
  } catch (cause) {
    if (cause instanceof PostRateLimitError) {
      return apiError(cause.message, 429);
    }

    if (cause instanceof PostingNotAllowedError) {
      return apiError(cause.message, 403);
    }

    console.error("Creating post failed:", cause);
    return apiError("Couldn't publish your post", 500);
  }
}
