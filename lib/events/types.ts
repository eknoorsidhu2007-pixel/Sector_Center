import type { EventCategory, EventImportance } from "./eight-k-items";

/**
 * A price-relevant company event. Matches the `company_events` table in
 * `supabase/migrations/20261216120000_company_events.sql`.
 *
 * Only public-domain sources feed this table today (SEC EDGAR). Licensed
 * sources can be added later as new `source` values without changing the shape.
 */
export type EventSource = "sec-8k";

export interface CompanyEventRow {
  /**
   * Source plus the source's own id, e.g. "sec-8k:0000050863-25-000123".
   * Lowercase source, at most 256 characters, and no `"`, `\` or control
   * characters, or the feed cursor rejects it (see `lib/feed/cursor.ts`).
   */
  id: string;
  source: EventSource;
  /** Zero-padded 10-digit CIK. Stable even when tickers change. */
  cik: string;
  /** Ticker at ingest time, or null when the filer has no listed ticker. */
  ticker: string | null;
  company_name: string;
  form: string;
  categories: EventCategory[];
  item_codes: string[];
  importance: EventImportance;
  /** One-line, human-readable description built from the item labels. */
  title: string;
  url: string;
  /** When the source published it (EDGAR acceptance time). */
  occurred_at: string;
}

export type EventDirection = "positive" | "negative" | "mixed" | "neutral" | "unclear";

/** AI reading of one event, written after the row is first stored. */
export interface EventAnalysis {
  /** One or two plain sentences on what happened, from the filing text. */
  summary: string;
  /** Likely effect on shareholders as the filing describes it. */
  direction: EventDirection;
  /** Headline dollar amount if the filing states one, else null. */
  amount_usd: number | null;
  counterparties: string[];
}

/** A row as read back, with the analysis columns (null until analyzed). */
export interface StoredCompanyEventRow extends CompanyEventRow {
  summary: string | null;
  direction: EventDirection | null;
  amount_usd: number | null;
  counterparties: string[];
  analysis_model: string | null;
  analyzed_at: string | null;
}

/** What the API returns to the browser. */
export interface CompanyEvent {
  id: string;
  source: EventSource;
  ticker: string | null;
  companyName: string;
  form: string;
  categories: EventCategory[];
  importance: EventImportance;
  title: string;
  url: string;
  occurredAt: string;
  /** Null until the AI step has read the filing. */
  summary: string | null;
  direction: EventDirection | null;
  amountUsd: number | null;
}

export interface CompanyEventsResponse {
  symbol: string;
  events: CompanyEvent[];
}
