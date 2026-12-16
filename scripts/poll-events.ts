/**
 * Polls EDGAR's latest 8-K filings and stores them as company events.
 *
 * Usage:
 *   npm run events:poll            one pass, then exit (for cron)
 *   npm run events:poll -- --watch every minute until stopped (for a worker)
 *
 * Needs SEC_USER_AGENT, NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY
 * in .env.local, and the company_events migration applied.
 */

import { pollEightKFilings } from "../lib/events/ingest";

const WATCH_INTERVAL_MS = 60_000;

function requireEnv(name: string, hint: string): void {
  if (!process.env[name]?.trim()) {
    throw new Error(`${name} is not configured. ${hint}`);
  }
}

async function runOnce(): Promise<void> {
  const startedAt = Date.now();
  const result = await pollEightKFilings();
  const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);

  console.log(
    `[${new Date().toISOString()}] ${result.filings} filings, ${result.newEvents.length} new, ${result.skipped} unparseable (${seconds}s)`
  );

  for (const event of result.newEvents) {
    console.log(
      `  ${event.importance.padEnd(6)} ${(event.ticker ?? "-").padEnd(6)} ${event.company_name}: ${event.title}`
    );
  }
}

async function main(): Promise<void> {
  requireEnv(
    "SEC_USER_AGENT",
    'EDGAR requires a User-Agent with contact info, e.g. SEC_USER_AGENT="Sector Center you@example.com".'
  );
  requireEnv("NEXT_PUBLIC_SUPABASE_URL", "Set the Supabase project URL.");
  requireEnv(
    "SUPABASE_SERVICE_ROLE_KEY",
    "Set the server-only service-role key. Never expose it to the browser."
  );

  if (!process.argv.includes("--watch")) {
    await runOnce();
    return;
  }

  // Sequential loop rather than setInterval, so a slow pass never overlaps
  // the next one and doubles the request rate against EDGAR.
  for (;;) {
    try {
      await runOnce();
    } catch (error) {
      // Keep the worker alive through transient SEC or database failures.
      console.error(error instanceof Error ? error.message : error);
    }

    await new Promise((resolve) => setTimeout(resolve, WATCH_INTERVAL_MS));
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
