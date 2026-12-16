"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null = null;

/**
 * Browser Supabase client, used only to start sign-in. Reads and writes of
 * user data go through our own API routes instead.
 *
 * `NEXT_PUBLIC_*` values are inlined at build time, so they are read
 * directly here rather than through `getSupabasePublicConfig`.
 */
export function getBrowserClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    return null;
  }

  client ??= createBrowserClient(url, anonKey);

  return client;
}
