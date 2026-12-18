import { NextResponse } from "next/server";

import { apiError, readJsonObject, requireUser } from "@/lib/api";
import {
  isReportReason,
  reportPost,
  ReportNotAllowedError,
  type ReportResponse,
} from "@/lib/moderation";
import type { ApiErrorResponse } from "@/lib/types";
import { isUuid } from "@/lib/validation";

/**
 * Report a post for review.
 *
 *   POST /api/posts/<id>/report  {"reason":"spam"}
 *
 * Three reports from different users hide the post until an admin reviews it.
 */

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(
  request: Request,
  context: RouteContext
): Promise<NextResponse<ReportResponse | ApiErrorResponse>> {
  const { id } = await context.params;

  if (!isUuid(id)) {
    return apiError("Post not found", 404);
  }

  const json = await readJsonObject(request);

  if ("response" in json) {
    return json.response;
  }

  if (!isReportReason(json.body.reason)) {
    return apiError("Choose a reason for the report", 400);
  }

  const session = await requireUser("Sign in to report posts");

  if ("response" in session) {
    return session.response;
  }

  try {
    await reportPost(session.supabase, session.user.id, id, json.body.reason);
    return NextResponse.json({ reported: true });
  } catch (cause) {
    if (cause instanceof ReportNotAllowedError) {
      return apiError(cause.message, 404);
    }

    console.error(`Reporting post ${id} failed:`, cause);
    return apiError("Couldn't send your report", 500);
  }
}
