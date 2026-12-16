/**
 * The AI company overview: a short read of what has happened at a company
 * recently, built only from its SEC filings. Matches the `overview` jsonb in
 * `company_overviews` (supabase/migrations/20261216130000_ai_overview.sql).
 */

export interface OverviewPoint {
  text: string;
  /** Ids of the company_events this point is based on. Never empty. */
  eventIds: string[];
}

export interface CompanyOverviewContent {
  /** Two or three sentences: the overall picture. */
  summary: string;
  recentDevelopments: OverviewPoint[];
  /** Things the filings say are still ahead (deal closings, votes, deadlines). */
  catalysts: OverviewPoint[];
  risks: OverviewPoint[];
}

export interface OverviewSource {
  id: string;
  title: string;
  url: string;
  occurredAt: string;
}

/** Shown with every overview. Keep it next to the content, never only in a footer. */
export const OVERVIEW_DISCLAIMER =
  "AI-generated summary of SEC filings. Not investment advice. May contain errors; check the linked filings.";

export interface CompanyOverviewResponse {
  symbol: string;
  companyName: string | null;
  overview: CompanyOverviewContent | null;
  generatedAt: string | null;
  sources: OverviewSource[];
  disclaimer: string;
}
