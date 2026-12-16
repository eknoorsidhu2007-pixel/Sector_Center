/**
 * Server-only reads and writes for `company_events`.
 *
 * Uses the service-role client from `lib/research/persist.ts`. Never import
 * this module from a client component.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { createResearchStore } from "../research/persist";
import type { EventImportance } from "./eight-k-items";
import type {
  CompanyEvent,
  CompanyEventRow,
  EventAnalysis,
  StoredCompanyEventRow,
} from "./types";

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

function toCompanyEvent(row: StoredCompanyEventRow): CompanyEvent {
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
    summary: row.summary,
    direction: row.direction,
    amountUsd: row.amount_usd === null ? null : Number(row.amount_usd),
  };
}

export interface ListEventsOptions {
  limit?: number;
  minImportance?: EventImportance;
}

/** Newest-first stored rows for one company, matched on CIK. */
export async function listCompanyEventRows(
  cik: string,
  options: ListEventsOptions & { since?: string } = {},
  client: SupabaseClient = createResearchStore()
): Promise<StoredCompanyEventRow[]> {
  const limit = Math.min(Math.max(options.limit ?? 25, 1), MAX_LIST_LIMIT);
  const importance = IMPORTANCE_AT_LEAST[options.minImportance ?? "low"];

  let query = client
    .from("company_events")
    .select("*")
    .eq("cik", cik)
    .in("importance", importance);

  if (options.since) {
    query = query.gte("occurred_at", options.since);
  }

  const { data, error } = await query
    .order("occurred_at", { ascending: false })
    .limit(limit);

  if (error) {
    throw failure("Failed to read company_events", error.message);
  }

  return (data ?? []) as StoredCompanyEventRow[];
}

/** Newest-first events for one company, shaped for the browser. */
export async function listCompanyEvents(
  cik: string,
  options: ListEventsOptions = {},
  client: SupabaseClient = createResearchStore()
): Promise<CompanyEvent[]> {
  const rows = await listCompanyEventRows(cik, options, client);

  return rows.map(toCompanyEvent);
}

export interface EventFeedOptions {
  /** Limit to these companies. Omit for every listed company. */
  ciks?: readonly string[];
  minImportance?: EventImportance;
  /** Keyset position: return only events strictly older than this one. */
  before?: { occurredAt: string; id: string } | null;
  limit: number;
}

/**
 * One newest-first page of events across companies, for the feed. Paginates
 * on (occurred_at, id) so rows inserted while a reader scrolls never shift
 * later pages. `before` values must be validated by the caller: they are
 * interpolated into a PostgREST filter, quoted.
 */
export async function listEventFeedPage(
  options: EventFeedOptions,
  client: SupabaseClient = createResearchStore()
): Promise<CompanyEvent[]> {
  const limit = Math.min(Math.max(options.limit, 1), MAX_LIST_LIMIT);
  const importance = IMPORTANCE_AT_LEAST[options.minImportance ?? "low"];

  let query = client
    .from("company_events")
    .select("*")
    .in("importance", importance);

  if (options.ciks) {
    query = query.in("cik", [...options.ciks]);
  } else {
    query = query.not("ticker", "is", null);
  }

  if (options.before) {
    const at = `"${options.before.occurredAt}"`;
    const id = `"${options.before.id}"`;
    query = query.or(`occurred_at.lt.${at},and(occurred_at.eq.${at},id.lt.${id})`);
  }

  const { data, error } = await query
    .order("occurred_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit);

  if (error) {
    throw failure("Failed to read company_events", error.message);
  }

  return ((data ?? []) as StoredCompanyEventRow[]).map(toCompanyEvent);
}

/** Medium- and high-importance events the AI has not read yet, newest first. */
export async function listUnanalyzedEvents(
  limit: number,
  client: SupabaseClient = createResearchStore()
): Promise<StoredCompanyEventRow[]> {
  const { data, error } = await client
    .from("company_events")
    .select("*")
    .is("analyzed_at", null)
    .in("importance", IMPORTANCE_AT_LEAST.medium)
    .order("occurred_at", { ascending: false })
    .limit(limit);

  if (error) {
    throw failure("Failed to read company_events", error.message);
  }

  return (data ?? []) as StoredCompanyEventRow[];
}

export async function saveEventAnalysis(
  id: string,
  analysis: EventAnalysis,
  model: string,
  client: SupabaseClient = createResearchStore()
): Promise<void> {
  const { error } = await client
    .from("company_events")
    .update({
      summary: analysis.summary,
      direction: analysis.direction,
      amount_usd: analysis.amount_usd,
      counterparties: analysis.counterparties,
      analysis_model: model,
      analyzed_at: new Date().toISOString(),
    })
    .eq("id", id);

  if (error) {
    throw failure("Failed to save event analysis", error.message);
  }
}

/** Rows by id, for showing an overview's sources. Order is newest first. */
export async function listEventsByIds(
  ids: readonly string[],
  client: SupabaseClient = createResearchStore()
): Promise<StoredCompanyEventRow[]> {
  if (ids.length === 0) {
    return [];
  }

  const { data, error } = await client
    .from("company_events")
    .select("*")
    .in("id", [...ids])
    .order("occurred_at", { ascending: false });

  if (error) {
    throw failure("Failed to read company_events", error.message);
  }

  return (data ?? []) as StoredCompanyEventRow[];
}
