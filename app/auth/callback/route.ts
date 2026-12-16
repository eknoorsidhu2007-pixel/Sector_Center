import { NextResponse } from "next/server";

import { safeNextPath } from "@/lib/supabase/redirect";
import { createUserClient } from "@/lib/supabase/server";

/**
 * Landing point for magic links and Google sign-in. Supabase sends the user
 * here with a one-time `code`, which we swap for a session cookie.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const next = safeNextPath(url.searchParams.get("next"));
  const failed = new URL("/sign-in?error=link", url.origin);

  if (!code) {
    return NextResponse.redirect(failed);
  }

  const supabase = await createUserClient();

  if (!supabase) {
    return NextResponse.redirect(failed);
  }

  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    console.error("Sign-in code exchange failed:", error.message);
    return NextResponse.redirect(failed);
  }

  return NextResponse.redirect(new URL(next, url.origin));
}
