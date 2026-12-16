import { NextResponse } from "next/server";

import { createUserClient } from "@/lib/supabase/server";

/** POST only, so a link or image on another site cannot sign a user out. */
export async function POST(request: Request): Promise<NextResponse> {
  const supabase = await createUserClient();

  if (supabase) {
    await supabase.auth.signOut();
  }

  return NextResponse.redirect(new URL("/", request.url), { status: 303 });
}
