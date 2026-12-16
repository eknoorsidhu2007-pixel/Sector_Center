import { classifyEightKItems } from "./eight-k-items";
import type { FeedFiling } from "./edgar-feed";
import type { CompanyEventRow } from "./types";

/** Resolves a CIK to its current ticker. Returns null for unlisted filers. */
export type TickerLookup = (cik: string) => Promise<string | null>;

function titleFor(filing: FeedFiling, labels: string[]): string {
  const prefix = filing.form.endsWith("/A") ? "Amended filing: " : "";

  if (labels.length === 0) {
    return `${prefix}${filing.form} filed`;
  }

  return `${prefix}${labels.join("; ")}`;
}

/**
 * Turns parsed 8-K filings into event rows. Filings whose only items are
 * exhibits or routine governance (all "low") are kept, since they are cheap to
 * store and a later AI pass may find something in them; the UI and the
 * overview can filter on `importance`.
 */
export async function buildEightKEvents(
  filings: readonly FeedFiling[],
  lookupTicker: TickerLookup
): Promise<CompanyEventRow[]> {
  const rows: CompanyEventRow[] = [];

  for (const filing of filings) {
    if (!filing.form.startsWith("8-K")) {
      continue;
    }

    const occurredAt = Date.parse(filing.updatedAt);

    if (Number.isNaN(occurredAt)) {
      continue;
    }

    const classified = classifyEightKItems(filing.itemCodes);
    const labels = classified.items
      .filter((item) => item.code !== "9.01")
      .map((item) => item.label);

    rows.push({
      id: `sec-8k:${filing.accessionNumber}`,
      source: "sec-8k",
      cik: filing.cik,
      ticker: await lookupTicker(filing.cik),
      company_name: filing.companyName,
      form: filing.form,
      categories: classified.categories,
      item_codes: classified.items.map((item) => item.code),
      importance: classified.importance,
      title: titleFor(filing, labels),
      url: filing.url,
      occurred_at: new Date(occurredAt).toISOString(),
    });
  }

  return rows;
}
