import { NextResponse } from "next/server";

import { listFollows, type FollowListResponse } from "@/lib/follows";
import { createUserClient, getSignedInUser } from "@/lib/supabase/server";
import type { ApiErrorResponse } from "@/lib/types";

/** The signed-in user's followed companies, newest first. */
export async function GET(): Promise<
  NextResponse<FollowListResponse | ApiErrorResponse>
> {
  const supabase = await createUserClient();

  if (!supabase) {
    return NextResponse.json({ error: "Sign-in is not configured" }, { status: 503 });
  }

  const user = await getSignedInUser(supabase);

  if (!user) {
    return NextResponse.json({ error: "Sign in to see your follows" }, { status: 401 });
  }

  try {
    return NextResponse.json({ follows: await listFollows(supabase, user.id) });
  } catch (error) {
    console.error("Listing follows failed:", error);
    return NextResponse.json({ error: "Couldn't load your follows" }, { status: 500 });
  }
}
