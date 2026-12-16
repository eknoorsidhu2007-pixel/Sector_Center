/**
 * Pulls readable text out of an 8-K so the AI can say what actually happened.
 *
 * The item codes only say what kind of event it was. The substance (contract
 * size, counterparty, who left) is in the 8-K body and, usually, in the
 * press release attached as Exhibit 99.1.
 */

import { fetchArchiveDocument, fetchArchiveIndex } from "../research/sec-client";

/** Enough for the key facts, small enough to keep each AI call cheap. */
const MAX_CHARS_PER_DOCUMENT = 12_000;

const ENTITY_MAP: Record<string, string> = {
  "&nbsp;": " ",
  "&#160;": " ",
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&rsquo;": "'",
  "&lsquo;": "'",
  "&rdquo;": '"',
  "&ldquo;": '"',
  "&mdash;": "-",
  "&ndash;": "-",
  "&#8217;": "'",
  "&#8220;": '"',
  "&#8221;": '"',
  "&#8212;": "-",
};

/** Strips markup from an EDGAR HTML document and collapses whitespace. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, " ")
    // XBRL inline headers hold hidden facts, not prose.
    .replace(/<ix:header[\s\S]*?<\/ix:header>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[#a-z0-9]+;/gi, (entity) => ENTITY_MAP[entity.toLowerCase()] ?? " ")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export interface FilingDocumentChoice {
  main: string | null;
  pressRelease: string | null;
}

/**
 * Picks the 8-K body and the Exhibit 99 press release from an accession's
 * file list. EDGAR file names vary by filing agent ("intc-20250822.htm",
 * "d123456d8k.htm", "ex99-1.htm", "dex991.htm"), so this is a heuristic.
 */
export function pickFilingDocuments(files: readonly string[]): FilingDocumentChoice {
  // R1.htm, R2.htm… are EDGAR's rendered XBRL pages, not documents.
  const html = files.filter(
    (name) => /\.html?$/i.test(name) && !/-index/i.test(name) && !/^R\d+\.htm$/i.test(name)
  );
  const isExhibit = (name: string) => /ex[-_]?\d|dex\d|exhibit/i.test(name);

  const pressRelease =
    html.find((name) => /ex[-_]?99|dex99|exhibit[-_]?99/i.test(name)) ?? null;
  const main = html.find((name) => !isExhibit(name)) ?? null;

  return { main, pressRelease };
}

export interface FilingText {
  main: string | null;
  pressRelease: string | null;
}

function clip(text: string | null): string | null {
  if (!text) {
    return null;
  }

  return text.length > MAX_CHARS_PER_DOCUMENT
    ? `${text.slice(0, MAX_CHARS_PER_DOCUMENT)}\n[truncated]`
    : text;
}

/** Fetches and cleans the 8-K body and press release. Costs 1-3 SEC requests. */
export async function fetchFilingText(
  cik: string,
  accessionNumber: string
): Promise<FilingText> {
  const files = await fetchArchiveIndex(cik, accessionNumber);
  const choice = pickFilingDocuments(files);

  const [main, pressRelease] = await Promise.all([
    choice.main ? fetchArchiveDocument(cik, accessionNumber, choice.main) : null,
    choice.pressRelease
      ? fetchArchiveDocument(cik, accessionNumber, choice.pressRelease)
      : null,
  ]);

  return {
    main: clip(main ? htmlToText(main) : null),
    pressRelease: clip(pressRelease ? htmlToText(pressRelease) : null),
  };
}
