import { NextResponse } from "next/server";

import { apiError, requireUser } from "@/lib/api";
import { setBlocked, type BlockResponse } from "@/lib/moderation";
import { getProfileByHandle, normalizeHandle } from "@/lib/profiles";
import type { ApiErrorResponse } from "@/lib/types";

/**
 * Block or unblock a user. Blocks hide posts in both directions.
 *
 *   PUT    /api/blocks/<handle>  -> block
 *   DELETE /api/blocks/<handle>  -> unblock
 *
 * Neither takes a body, so they cannot be reached by a cross-site form post
 * (forms only send GET and POST).
 */

type RouteContext = { params: Promise<{ handle: string }> };

async function changeBlock(
  context: RouteContext,
  blocked: boolean
): Promise<NextResponse<BlockResponse | ApiErrorResponse>> {
  const handle = normalizeHandle((await context.params).handle);

  if (!handle) {
    return apiError("User not found", 404);
  }

  const session = await requireUser("Sign in to block users");

  if ("response" in session) {
    return session.response;
  }

  try {
    const target = await getProfileByHandle(session.supabase, handle);

    if (!target) {
      return apiError("User not found", 404);
    }

    if (target.id === session.user.id) {
      return apiError("You can't block yourself", 400);
    }

    await setBlocked(session.supabase, session.user.id, target.id, blocked);
    return NextResponse.json({ blocked });
  } catch (cause) {
    console.error(`${blocked ? "Blocking" : "Unblocking"} @${handle} failed:`, cause);
    return apiError(`Couldn't ${blocked ? "block" : "unblock"} @${handle}`, 500);
  }
}

export async function PUT(
  _request: Request,
  context: RouteContext
): Promise<NextResponse<BlockResponse | ApiErrorResponse>> {
  return changeBlock(context, true);
}

export async function DELETE(
  _request: Request,
  context: RouteContext
): Promise<NextResponse<BlockResponse | ApiErrorResponse>> {
  return changeBlock(context, false);
}
