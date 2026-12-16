/**
 * Parser for EDGAR's "latest filings" Atom feed.
 *
 * Pure functions only, so the parsing can be checked against a saved feed
 * without touching the network. Fetching lives in `lib/research/sec-client.ts`.
 *
 * One entry looks like this (summary is HTML-escaped inside the XML):
 *
 *   <entry>
 *     <title>8-K - INTEL CORP (0000050863) (Filer)</title>
 *     <link rel="alternate" type="text/html" href="https://www.sec.gov/Archives/edgar/data/50863/000005086325000123/0000050863-25-000123-index.htm"/>
 *     <summary type="html"> &lt;b&gt;Filed:&lt;/b&gt; 2025-08-22 &lt;b&gt;AccNo:&lt;/b&gt; 0000050863-25-000123 &lt;b&gt;Size:&lt;/b&gt; 1 MB&lt;br&gt;Item 1.01: Entry into a Material Definitive Agreement&lt;br&gt;Item 9.01: Financial Statements and Exhibits</summary>
 *     <updated>2025-08-22T16:05:12-04:00</updated>
 *     <category scheme="https://www.sec.gov/" label="form type" term="8-K"/>
 *     <id>urn:tag:sec.gov,2008:accession-number=0000050863-25-000123</id>
 *   </entry>
 */

export interface FeedFiling {
  accessionNumber: string;
  form: string;
  companyName: string;
  /** Zero-padded 10-digit CIK. */
  cik: string;
  /** "Filer" for the company that filed; other roles are dropped. */
  role: string;
  /** Acceptance time as EDGAR reports it, ISO 8601 with offset. */
  updatedAt: string;
  /** Filing date, YYYY-MM-DD. */
  filedOn: string | null;
  /** Link to the filing index page on sec.gov. */
  url: string;
  /** 8-K item codes listed in the summary, e.g. ["1.01", "9.01"]. */
  itemCodes: string[];
}

const ACCESSION_PATTERN = /\d{10}-\d{2}-\d{6}/;

function decodeEntities(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, dec: string) =>
      String.fromCharCode(Number.parseInt(dec, 10))
    )
    // Last, so "&amp;lt;" decodes to "&lt;" rather than "<".
    .replace(/&amp;/g, "&");
}

function tagText(xml: string, tag: string): string | null {
  const match = xml.match(
    new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i")
  );

  return match ? decodeEntities(match[1]).trim() : null;
}

function attribute(xml: string, tag: string, name: string): string | null {
  const element = xml.match(new RegExp(`<${tag}\\s[^>]*>`, "i"));

  if (!element) {
    return null;
  }

  const value = element[0].match(new RegExp(`\\s${name}="([^"]*)"`, "i"));

  return value ? decodeEntities(value[1]).trim() : null;
}

/** "8-K - INTEL CORP (0000050863) (Filer)" → name, CIK, role. */
function parseTitle(
  title: string
): { form: string; companyName: string; cik: string; role: string } | null {
  const match = title.match(/^(.+?)\s+-\s+(.+)\s+\((\d{1,10})\)\s+\(([^)]+)\)\s*$/);

  if (!match) {
    return null;
  }

  return {
    form: match[1].trim(),
    companyName: match[2].trim(),
    cik: match[3].padStart(10, "0"),
    role: match[4].trim(),
  };
}

/** Pulls "Item 1.01" style codes out of the summary text. */
export function parseItemCodes(summary: string): string[] {
  const codes = new Set<string>();

  for (const match of summary.matchAll(/Item\s+(\d{1,2}\.\d{2})/gi)) {
    codes.add(match[1]);
  }

  return [...codes];
}

function parseEntry(entry: string): FeedFiling | null {
  const title = tagText(entry, "title");
  const parsed = title ? parseTitle(title) : null;

  if (!parsed) {
    return null;
  }

  const summary = tagText(entry, "summary") ?? "";
  const id = tagText(entry, "id") ?? "";
  const accession =
    id.match(ACCESSION_PATTERN)?.[0] ?? summary.match(ACCESSION_PATTERN)?.[0];
  const url = attribute(entry, "link", "href");
  const updatedAt = tagText(entry, "updated");

  if (!accession || !url || !updatedAt) {
    return null;
  }

  const form = attribute(entry, "category", "term") ?? parsed.form;
  const filedOn = summary.match(/Filed:\s*(?:<[^>]+>\s*)*(\d{4}-\d{2}-\d{2})/i)?.[1] ?? null;

  return {
    accessionNumber: accession,
    form,
    companyName: parsed.companyName,
    cik: parsed.cik,
    role: parsed.role,
    updatedAt,
    filedOn,
    url,
    itemCodes: parseItemCodes(summary),
  };
}

/**
 * Parses the feed into filings, newest first. Entries for other parties to a
 * filing (e.g. "Subject" or "Reporting") are dropped, and each accession
 * number appears once. Malformed entries are skipped rather than failing the
 * whole batch, and counted so the caller can log them.
 */
export function parseLatestFilingsFeed(xml: string): {
  filings: FeedFiling[];
  skipped: number;
} {
  const filings: FeedFiling[] = [];
  const seen = new Set<string>();
  let skipped = 0;

  for (const match of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/gi)) {
    const filing = parseEntry(match[1]);

    if (!filing) {
      skipped += 1;
      continue;
    }

    if (filing.role !== "Filer" || seen.has(filing.accessionNumber)) {
      continue;
    }

    seen.add(filing.accessionNumber);
    filings.push(filing);
  }

  return { filings, skipped };
}
