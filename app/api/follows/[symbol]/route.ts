import { NextResponse } from "next/server";

import {
  FollowLimitError,
  getFollow,
  isFollowKind,
  removeFollow,
  setFollow,
  type FollowStateResponse,
} from "@/lib/follows";
import { createUserClient, getSignedInUser } from "@/lib/supabase/server";
import type { ApiErrorResponse } from "@/lib/types";
import { normalizeSymbol } from "@/lib/validation";

/**
 * Follow state for one company.
 *
 *   GET    /api/follows/AAPL                       -> current state
 *   PUT    /api/follows/AAPL  {"kind":"holding"}   -> follow or change kind
 *   DELETE /api/follows/AAPL                       -> unfollow
 *
 * GET answers signed-out visitors too (signedIn: false), so the Follow
 * button can render a sign-in prompt without a second request.
 */

type RouteContext = { params: Promise<{ symbol: string }> };

function error(message: string, status: number): NextResponse<ApiErrorResponse> {
  return NextResponse.json({ error: message }, { status });
}

async function symbolFrom(context: RouteContext): Promise<string | null> {
  return normalizeSymbol((await context.params).symbol);
}

export async function GET(
  _request: Request,
  context: RouteContext
): Promise<NextResponse<FollowStateResponse | ApiErrorResponse>> {
  const symbol = await symbolFrom(context);

  if (!symbol) {
    return error("A valid ticker symbol is required", 400);
  }

  const supabase = await createUserClient();

  if (!supabase) {
    return NextResponse.json({ available: false, signedIn: false, follow: null });
  }

  const user = await getSignedInUser(supabase);

  if (!user) {
    return NextResponse.json({ available: true, signedIn: false, follow: null });
  }

  try {
    const follow = await getFollow(supabase, user.id, symbol);
    return NextResponse.json({ available: true, signedIn: true, follow });
  } catch (cause) {
    console.error(`Reading follow for ${symbol} failed:`, cause);
    return error("Couldn't load follow status", 500);
  }
}

export async function PUT(
  request: Request,
  context: RouteContext
): Promise<NextResponse<FollowStateResponse | ApiErrorResponse>> {
  const symbol = await symbolFrom(context);

  if (!symbol) {
    return error("A valid ticker symbol is required", 400);
  }

  // Requiring JSON means a plain cross-site form post cannot reach this.
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return error("Expected a JSON body", 415);
  }

  let kind: unknown;

  try {
    kind = ((await request.json()) as { kind?: unknown }).kind ?? "watching";
  } catch {
    return error("Expected a JSON body", 400);
  }

  if (!isFollowKind(kind)) {
    return error('kind must be "watching" or "holding"', 400);
  }

  const supabase = await createUserClient();

  if (!supabase) {
    return error("Sign-in is not configured", 503);
  }

  const user = await getSignedInUser(supabase);

  if (!user) {
    return error("Sign in to follow companies", 401);
  }

  try {
    const follow = await setFollow(supabase, user.id, symbol, kind);
    return NextResponse.json({ available: true, signedIn: true, follow });
  } catch (cause) {
    if (cause instanceof FollowLimitError) {
      return error(cause.message, 409);
    }

    console.error(`Saving follow for ${symbol} failed:`, cause);
    return error("Couldn't save follow", 500);
  }
}

export async function DELETE(
  _request: Request,
  context: RouteContext
): Promise<NextResponse<FollowStateResponse | ApiErrorResponse>> {
  const symbol = await symbolFrom(context);

  if (!symbol) {
    return error("A valid ticker symbol is required", 400);
  }

  const supabase = await createUserClient();

  if (!supabase) {
    return error("Sign-in is not configured", 503);
  }

  const user = await getSignedInUser(supabase);

  if (!user) {
    return error("Sign in to follow companies", 401);
  }

  try {
    await removeFollow(supabase, user.id, symbol);
    return NextResponse.json({ available: true, signedIn: true, follow: null });
  } catch (cause) {
    console.error(`Removing follow for ${symbol} failed:`, cause);
    return error("Couldn't remove follow", 500);
  }
}
