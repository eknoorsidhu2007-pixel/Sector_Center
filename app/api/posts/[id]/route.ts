import { NextResponse } from "next/server";

import { apiError, readJsonObject, requireUser } from "@/lib/api";
import { deletePost, updatePost } from "@/lib/posts";
import { validatePostBody } from "@/lib/posts/text";
import type { PostResponse } from "@/lib/posts/types";
import type { ApiErrorResponse } from "@/lib/types";
import { isUuid } from "@/lib/validation";

/**
 * Edit or delete one of the signed-in user's own posts.
 *
 *   PATCH  /api/posts/<id>  {"body":"..."}
 *   DELETE /api/posts/<id>
 *
 * Someone else's post answers 404, the same as a missing one.
 */

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(
  request: Request,
  context: RouteContext
): Promise<NextResponse<PostResponse | ApiErrorResponse>> {
  const { id } = await context.params;

  if (!isUuid(id)) {
    return apiError("Post not found", 404);
  }

  const json = await readJsonObject(request);

  if ("response" in json) {
    return json.response;
  }

  const validation = validatePostBody(json.body.body);

  if (!validation.ok) {
    return apiError(validation.error, 400);
  }

  const session = await requireUser("Sign in to edit posts");

  if ("response" in session) {
    return session.response;
  }

  try {
    const post = await updatePost(session.supabase, session.user.id, id, validation.body);
    return post ? NextResponse.json({ post }) : apiError("Post not found", 404);
  } catch (cause) {
    console.error(`Editing post ${id} failed:`, cause);
    return apiError("Couldn't save your edit", 500);
  }
}

export async function DELETE(
  _request: Request,
  context: RouteContext
): Promise<NextResponse<{ deleted: true } | ApiErrorResponse>> {
  const { id } = await context.params;

  if (!isUuid(id)) {
    return apiError("Post not found", 404);
  }

  const session = await requireUser("Sign in to delete posts");

  if ("response" in session) {
    return session.response;
  }

  try {
    const deleted = await deletePost(session.supabase, session.user.id, id);
    return deleted ? NextResponse.json({ deleted: true }) : apiError("Post not found", 404);
  } catch (cause) {
    console.error(`Deleting post ${id} failed:`, cause);
    return apiError("Couldn't delete your post", 500);
  }
}
