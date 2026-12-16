/**
 * Where to send a user after sign-in. Only same-site paths are allowed, so a
 * crafted link like `/sign-in?next=https://evil.example` cannot bounce a
 * freshly signed-in user to another site.
 */
export function safeNextPath(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) {
    return "/";
  }

  return raw;
}
