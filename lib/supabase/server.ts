/**
 * Supabase client that acts as the signed-in user, for Server Components,
 * Route Handlers and Server Functions.
 *
 * It uses the anon key plus the user's session cookie, so every query runs
 * under row-level security as that user. Use this for anything a user owns
 * (profiles, follows). Server-only research data keeps using the
 * service-role client in `lib/research/persist.ts`.
 */

import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

import { getSupabasePublicConfig } from "./config";

/** Returns null when Supabase auth is not configured. */
export async function createUserClient(): Promise<SupabaseClient | null> {
  const config = getSupabasePublicConfig();

  if (!config) {
    return null;
  }

  const cookieStore = await cookies();

  return createServerClient(config.url, config.anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server Components cannot set cookies. That is fine: `proxy.ts`
          // refreshes the session cookie on every request before rendering.
        }
      },
    },
  });
}

export interface SignedInUser {
  id: string;
  email: string | null;
}

/**
 * The verified signed-in user, or null. `getClaims` checks the token's
 * signature rather than trusting the cookie as-is.
 */
export async function getSignedInUser(
  client: SupabaseClient
): Promise<SignedInUser | null> {
  const { data, error } = await client.auth.getClaims();

  if (error || !data?.claims?.sub) {
    return null;
  }

  const email = data.claims.email;

  return {
    id: data.claims.sub,
    email: typeof email === "string" ? email : null,
  };
}
