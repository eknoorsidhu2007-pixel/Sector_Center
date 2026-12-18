/**
 * Polls EDGAR's latest 8-K filings and stores them as company events.
 *
 * Usage:
 *   npm run events:poll            one pass, then exit (for cron)
 *   npm run events:poll -- --watch every minute until stopped (for a worker)
 *
 * Needs SEC_USER_AGENT, NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY
 * in .env.local, and both supabase/migrations/2026121612* and *13* applied.
 *
 * With an AI key also set (ANTHROPIC_API_KEY, or GEMINI_API_KEY with
 * SECTOR_AI_PROVIDER=gemini), each pass then has the AI read the new
 * filings and rebuild the overview of every company that had one. Without it,
 * the free event feed runs on its own.
 */

import { aiKeyEnvName, aiProvider } from "../lib/ai/client";
import { aiEnabled, analyzePendingEvents, refreshOverview } from "../lib/events/analyze";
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

  if (!aiEnabled()) {
    return;
  }

  const analysis = await analyzePendingEvents();

  console.log(
    `  AI: ${analysis.analyzed} filings read, ${analysis.declined} declined, ${analysis.failed} failed`
  );

  for (const cik of analysis.ciks) {
    try {
      const outcome = await refreshOverview(cik);
      const detail =
        outcome.kind === "rejected"
          ? `rejected (${outcome.problems.slice(0, 3).join("; ")})`
          : outcome.kind === "skipped"
            ? `skipped (${outcome.reason})`
            : "updated";

      console.log(`  Overview ${cik}: ${detail}`);
    } catch (error) {
      console.error(`  Overview ${cik} failed:`, error instanceof Error ? error.message : error);
    }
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

  if (aiEnabled()) {
    console.log(`AI provider: ${aiProvider()}.`);
  } else {
    console.log(`${aiKeyEnvName()} is not set: collecting events only, no AI summaries.`);
  }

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
