/**
 * Server-only Anthropic client and model settings.
 *
 * AI features are optional: with no ANTHROPIC_API_KEY set, `getAnthropic()`
 * returns null and callers skip their AI step instead of failing, so the free
 * event feed keeps running on its own.
 */

import Anthropic from "@anthropic-ai/sdk";

/** Reads one event at a time. High volume, so a small fast model. */
const DEFAULT_TRIAGE_MODEL = "claude-haiku-5-5";
/** Writes the company overview. Lower volume, needs the strongest judgment. */
const DEFAULT_OVERVIEW_MODEL = "claude-opus-5-5";

let client: Anthropic | null | undefined;

export function getAnthropic(): Anthropic | null {
  if (typeof window !== "undefined") {
    throw new Error("The Anthropic client is server-only");
  }

  if (client === undefined) {
    client = process.env.ANTHROPIC_API_KEY?.trim() ? new Anthropic() : null;
  }

  return client;
}

/** Override with SECTOR_AI_TRIAGE_MODEL. */
export function triageModel(): string {
  return process.env.SECTOR_AI_TRIAGE_MODEL?.trim() || DEFAULT_TRIAGE_MODEL;
}

/** Override with SECTOR_AI_OVERVIEW_MODEL, e.g. "claude-sonnet-5-5" to halve cost. */
export function overviewModel(): string {
  return process.env.SECTOR_AI_OVERVIEW_MODEL?.trim() || DEFAULT_OVERVIEW_MODEL;
}
