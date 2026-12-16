/**
 * The AI half of the pipeline: read new filings, then refresh the overview of
 * every company that had one. Server-only; called by `scripts/poll-events.ts`.
 *
 * Does nothing (and costs nothing) when ANTHROPIC_API_KEY is not set.
 */

import { getAnthropic } from "../ai/client";
import { generateOverview, type GenerateOutcome } from "../overview/generate";
import { saveOverview } from "../overview/store";
import { fetchFilingText } from "./filing-text";
import {
  listCompanyEventRows,
  listUnanalyzedEvents,
  saveEventAnalysis,
} from "./store";
import { triageEvent } from "./triage";

/** Per pass. A busy minute on EDGAR is rarely more than this many 8-Ks. */
const ANALYZE_BATCH = 25;
const OVERVIEW_WINDOW_DAYS = 180;
const OVERVIEW_MAX_EVENTS = 40;

export interface AnalyzeResult {
  analyzed: number;
  declined: number;
  failed: number;
  /** Companies with newly analyzed events, whose overview should be rebuilt. */
  ciks: string[];
}

export function aiEnabled(): boolean {
  return getAnthropic() !== null;
}

function accessionFromEventId(id: string): string {
  return id.slice(id.indexOf(":") + 1);
}

export async function analyzePendingEvents(): Promise<AnalyzeResult> {
  const result: AnalyzeResult = { analyzed: 0, declined: 0, failed: 0, ciks: [] };

  if (!aiEnabled()) {
    return result;
  }

  const ciks = new Set<string>();

  for (const event of await listUnanalyzedEvents(ANALYZE_BATCH)) {
    try {
      const text = await fetchFilingText(event.cik, accessionFromEventId(event.id));
      const outcome = await triageEvent(event, text);

      if (!outcome) {
        break;
      }

      await saveEventAnalysis(event.id, outcome.analysis, outcome.model);
      ciks.add(event.cik);

      if (outcome.kind === "analyzed") {
        result.analyzed += 1;
      } else {
        result.declined += 1;
      }
    } catch (error) {
      // Left unanalyzed, so the next pass retries it.
      result.failed += 1;
      console.error(`Analysis failed for ${event.id}:`, error instanceof Error ? error.message : error);
    }
  }

  result.ciks = [...ciks];

  return result;
}

export async function refreshOverview(cik: string): Promise<GenerateOutcome> {
  const since = new Date(Date.now() - OVERVIEW_WINDOW_DAYS * 86_400_000).toISOString();
  const events = await listCompanyEventRows(cik, {
    since,
    limit: OVERVIEW_MAX_EVENTS,
    minImportance: "medium",
  });

  if (events.length === 0) {
    return { kind: "skipped", reason: "no recent events" };
  }

  const latest = events[0];
  const outcome = await generateOverview({
    companyName: latest.company_name,
    ticker: latest.ticker,
    events,
  });

  if (outcome.kind === "generated") {
    await saveOverview({
      cik,
      ticker: latest.ticker,
      company_name: latest.company_name,
      overview: outcome.content,
      event_ids: events.map((event) => event.id),
      model: outcome.model,
    });
  }

  return outcome;
}
