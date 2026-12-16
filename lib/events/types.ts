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
  /** Source plus the source's own id, e.g. "sec-8k:0000050863-25-000123". */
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
}

export interface CompanyEventsResponse {
  symbol: string;
  events: CompanyEvent[];
}
