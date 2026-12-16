/**
 * One polling pass over EDGAR's latest 8-K filings.
 *
 * Server-only. Run it on a schedule (see `scripts/poll-events.ts`); a page
 * request should never trigger it.
 */

import { resolveByCik } from "../research/entities";
import { fetchLatestFilingsFeed } from "../research/sec-client";
import { buildEightKEvents } from "./build";
import { parseLatestFilingsFeed } from "./edgar-feed";
import { findExistingEventIds, upsertCompanyEvents } from "./store";
import type { CompanyEventRow } from "./types";

/** EDGAR's feed returns at most 100 entries per page. */
const FEED_PAGE_SIZE = 100;

export interface PollResult {
  /** Filings in the feed after dropping non-filer roles and duplicates. */
  filings: number;
  /** Entries that could not be parsed. */
  skipped: number;
  /** Events not seen before this pass, newest first. */
  newEvents: CompanyEventRow[];
}

async function lookupTicker(cik: string): Promise<string | null> {
  try {
    return (await resolveByCik(cik))?.ticker ?? null;
  } catch (error) {
    // Ticker is a convenience; CIK is the key. Keep the event either way.
    console.error(`Ticker lookup failed for CIK ${cik}:`, error);

    return null;
  }
}

export async function pollEightKFilings(): Promise<PollResult> {
  const xml = await fetchLatestFilingsFeed("8-K", FEED_PAGE_SIZE);

  if (!xml) {
    return { filings: 0, skipped: 0, newEvents: [] };
  }

  const { filings, skipped } = parseLatestFilingsFeed(xml);
  const rows = await buildEightKEvents(filings, lookupTicker);
  const existing = await findExistingEventIds(rows.map((row) => row.id));

  await upsertCompanyEvents(rows);

  return {
    filings: filings.length,
    skipped,
    newEvents: rows.filter((row) => !existing.has(row.id)),
  };
}
