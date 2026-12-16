/**
 * Guards run on every AI overview before it is stored. An overview that fails
 * one is regenerated once and otherwise dropped, never shown.
 */

import type { CompanyOverviewContent, OverviewPoint } from "./types";

const SCALE: Record<string, number> = {
  thousand: 1e3,
  k: 1e3,
  million: 1e6,
  m: 1e6,
  mm: 1e6,
  billion: 1e9,
  bn: 1e9,
  b: 1e9,
  trillion: 1e12,
  t: 1e12,
};

/** Small whole numbers are usually counts the model made ("three filings"). */
const MAX_FREE_INTEGER = 50;
const RELATIVE_TOLERANCE = 0.005;

/**
 * Every number in a text, with "$8.9 billion" read as 8,900,000,000.
 * Percent signs and currency symbols are ignored; the value is what matters.
 */
export function extractNumbers(text: string): number[] {
  const values: number[] = [];
  const pattern =
    /(\d[\d,]*(?:\.\d+)?)(?:\s*(thousand|million|billion|trillion|bn|mm|[kmbt])\b)?/gi;

  for (const match of text.matchAll(pattern)) {
    const base = Number.parseFloat(match[1].replace(/,/g, ""));

    if (!Number.isFinite(base)) {
      continue;
    }

    const scale = match[2] ? SCALE[match[2].toLowerCase()] ?? 1 : 1;

    values.push(base * scale);
  }

  return values;
}

function matches(value: number, known: readonly number[]): boolean {
  return known.some((candidate) => {
    if (candidate === value) {
      return true;
    }

    const largest = Math.max(Math.abs(candidate), Math.abs(value));

    return largest > 0 && Math.abs(candidate - value) / largest <= RELATIVE_TOLERANCE;
  });
}

function allPoints(content: CompanyOverviewContent): OverviewPoint[] {
  return [...content.recentDevelopments, ...content.catalysts, ...content.risks];
}

function allText(content: CompanyOverviewContent): string {
  return [content.summary, ...allPoints(content).map((point) => point.text)].join("\n");
}

const ADVICE_PATTERN =
  /\b(you should|we recommend|recommend(?:ed|s)? (?:buying|selling|holding)|(?:strong )?(?:buy|sell|hold) (?:rating|recommendation|signal)|price target|undervalued|overvalued|good time to (?:buy|sell)|consider (?:buying|selling))\b/i;

export interface CheckResult {
  ok: boolean;
  problems: string[];
}

/**
 * @param inputText everything the model was given, as one string
 * @param eventIds  ids the model was allowed to cite
 */
export function checkOverview(
  content: CompanyOverviewContent,
  inputText: string,
  eventIds: ReadonlySet<string>
): CheckResult {
  const problems: string[] = [];
  const known = extractNumbers(inputText);

  for (const value of extractNumbers(allText(content))) {
    const freeCount = Number.isInteger(value) && value <= MAX_FREE_INTEGER;

    if (!freeCount && !matches(value, known)) {
      problems.push(`number ${value} does not appear in the filings`);
    }
  }

  for (const point of allPoints(content)) {
    if (point.eventIds.length === 0) {
      problems.push(`no source for: ${point.text}`);
    }

    for (const id of point.eventIds) {
      if (!eventIds.has(id)) {
        problems.push(`unknown source ${id}`);
      }
    }
  }

  if (ADVICE_PATTERN.test(allText(content))) {
    problems.push("reads as investment advice");
  }

  return { ok: problems.length === 0, problems };
}
