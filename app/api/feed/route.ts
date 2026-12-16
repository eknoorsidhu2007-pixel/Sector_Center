import { NextResponse } from "next/server";

import { decodeCursor, FIRST_PAGE, getFeedPage, getFeedScope } from "@/lib/feed";
import type { FeedResponse } from "@/lib/feed/types";
import type { ApiErrorResponse } from "@/lib/types";

/**
 * One page of the home feed, newest first. Personal for signed-in users who
 * follow companies, general otherwise. Reads only from our database.
 *
 *   /api/feed                  -> first page
 *   /api/feed?cursor=<opaque>  -> the page after it (from `nextCursor`)
 */
export async function GET(
  request: Request
): Promise<NextResponse<FeedResponse | ApiErrorResponse>> {
  const rawCursor = new URL(request.url).searchParams.get("cursor");
  const cursor = rawCursor ? decodeCursor(rawCursor) : FIRST_PAGE;

  if (!cursor) {
    return NextResponse.json({ error: "Invalid cursor" }, { status: 400 });
  }

  try {
    const scope = await getFeedScope();
    const page = await getFeedPage(scope, cursor);

    return NextResponse.json(
      { mode: scope.mode, ...page },
      // Depends on the session cookie, so it must never sit in a shared cache.
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    console.error("Feed lookup failed:", error);

    return NextResponse.json(
      { error: "The feed is unavailable right now" },
      { status: 503 }
    );
  }
}
