/**
 * Public Supabase settings for user-facing auth.
 *
 * Both values are safe in the browser: the anon key only grants what
 * row-level security allows. The service-role key lives in
 * `lib/research/persist.ts` and must never be used here.
 */

export interface SupabasePublicConfig {
  url: string;
  anonKey: string;
}

/** Returns null when auth is not configured, so callers can degrade cleanly. */
export function getSupabasePublicConfig(): SupabasePublicConfig | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!url || !anonKey) {
    return null;
  }

  return { url, anonKey };
}
