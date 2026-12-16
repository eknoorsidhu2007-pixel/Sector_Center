/**
 * Server-only reads and writes for `company_events`.
 *
 * Uses the service-role client from `lib/research/persist.ts`. Never import
 * this module from a client component.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { createResearchStore } from "../research/persist";
import type { EventImportance } from "./eight-k-items";
import type { CompanyEvent, CompanyEventRow } from "./types";

const UPSERT_CHUNK = 500;
const MAX_LIST_LIMIT = 100;

const IMPORTANCE_AT_LEAST: Record<EventImportance, EventImportance[]> = {
  high: ["high"],
  medium: ["high", "medium"],
  low: ["high", "medium", "low"],
};

function failure(action: string, message: string): Error {
  if (message.includes("company_events") && message.includes("does not exist")) {
    return new Error(
      `${action}: ${message}. Apply supabase/migrations/20261216120000_company_events.sql first.`
    );
  }

  return new Error(`${action}: ${message}`);
}

/**
 * Inserts new events and refreshes existing ones. Re-polling the same feed
 * writes the same ids, so this is safe to run every minute.
 */
export async function upsertCompanyEvents(
  rows: readonly CompanyEventRow[],
  client: SupabaseClient = createResearchStore()
): Promise<number> {
  for (let offset = 0; offset < rows.length; offset += UPSERT_CHUNK) {
    const chunk = rows.slice(offset, offset + UPSERT_CHUNK);
    const { error } = await client
      .from("company_events")
      .upsert(chunk, { onConflict: "id" });

    if (error) {
      throw failure("Failed to upsert company_events", error.message);
    }
  }

  return rows.length;
}

/** Ids among `ids` that are already stored, so the poller can report what is new. */
export async function findExistingEventIds(
  ids: readonly string[],
  client: SupabaseClient = createResearchStore()
): Promise<Set<string>> {
  if (ids.length === 0) {
    return new Set();
  }

  const { data, error } = await client
    .from("company_events")
    .select("id")
    .in("id", [...ids]);

  if (error) {
    throw failure("Failed to read company_events", error.message);
  }

  return new Set((data ?? []).map((row) => row.id as string));
}

function toCompanyEvent(row: CompanyEventRow): CompanyEvent {
  return {
    id: row.id,
    source: row.source,
    ticker: row.ticker,
    companyName: row.company_name,
    form: row.form,
    categories: row.categories,
    importance: row.importance,
    title: row.title,
    url: row.url,
    occurredAt: row.occurred_at,
  };
}

export interface ListEventsOptions {
  limit?: number;
  minImportance?: EventImportance;
}

/** Newest-first events for one company, matched on CIK. */
export async function listCompanyEvents(
  cik: string,
  options: ListEventsOptions = {},
  client: SupabaseClient = createResearchStore()
): Promise<CompanyEvent[]> {
  const limit = Math.min(Math.max(options.limit ?? 25, 1), MAX_LIST_LIMIT);
  const importance = IMPORTANCE_AT_LEAST[options.minImportance ?? "low"];

  const { data, error } = await client
    .from("company_events")
    .select("*")
    .eq("cik", cik)
    .in("importance", importance)
    .order("occurred_at", { ascending: false })
    .limit(limit);

  if (error) {
    throw failure("Failed to read company_events", error.message);
  }

  return ((data ?? []) as CompanyEventRow[]).map(toCompanyEvent);
}
