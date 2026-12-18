/**
 * Server-only AI provider settings and clients.
 *
 * SECTOR_AI_PROVIDER picks who runs the filing triage and company overview:
 *   - "anthropic" (default): Claude, needs ANTHROPIC_API_KEY.
 *   - "gemini": Google Gemini, needs GEMINI_API_KEY. Has a free tier, which
 *     makes it the cheap choice for a proof of concept.
 *
 * AI features are optional: when the chosen provider has no key, the getters
 * return null and callers skip their AI step instead of failing, so the free
 * event feed keeps running on its own. The other provider's key is never used
 * as a silent fallback.
 */

import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenAI } from "@google/genai";

export type AiProvider = "anthropic" | "gemini";

const PROVIDERS: readonly AiProvider[] = ["anthropic", "gemini"];

const KEY_ENV: Record<AiProvider, string> = {
  anthropic: "ANTHROPIC_API_KEY",
  gemini: "GEMINI_API_KEY",
};

/** Reads one event at a time. High volume, so a small fast model. */
const DEFAULT_TRIAGE_MODEL: Record<AiProvider, string> = {
  anthropic: "claude-haiku-5-5",
  gemini: "gemini-3.5-flash-lite",
};

/** Writes the company overview. Lower volume, needs the strongest judgment. */
const DEFAULT_OVERVIEW_MODEL: Record<AiProvider, string> = {
  anthropic: "claude-opus-5-5",
  gemini: "gemini-3.8-flash",
};

function assertServer(): void {
  if (typeof window !== "undefined") {
    throw new Error("AI clients are server-only");
  }
}

/** Throws on an unknown value so a typo is loud instead of silently turning AI off. */
export function aiProvider(): AiProvider {
  const raw = process.env.SECTOR_AI_PROVIDER?.trim().toLowerCase() || "anthropic";

  if (!PROVIDERS.includes(raw as AiProvider)) {
    throw new Error(
      `SECTOR_AI_PROVIDER must be one of ${PROVIDERS.join(", ")} (got "${raw}")`
    );
  }

  return raw as AiProvider;
}

/** The env variable holding the chosen provider's key, for log messages. */
export function aiKeyEnvName(): string {
  return KEY_ENV[aiProvider()];
}

function apiKey(provider: AiProvider): string | null {
  return process.env[KEY_ENV[provider]]?.trim() || null;
}

/** True when the chosen provider has a key. */
export function aiEnabled(): boolean {
  return apiKey(aiProvider()) !== null;
}

let anthropicClient: Anthropic | null | undefined;
let geminiClient: GoogleGenAI | null | undefined;

/** Null unless the provider is "anthropic" and ANTHROPIC_API_KEY is set. */
export function getAnthropic(): Anthropic | null {
  assertServer();

  if (aiProvider() !== "anthropic") {
    return null;
  }

  if (anthropicClient === undefined) {
    const key = apiKey("anthropic");
    anthropicClient = key ? new Anthropic({ apiKey: key }) : null;
  }

  return anthropicClient;
}

/**
 * Null unless the provider is "gemini" and GEMINI_API_KEY is set. The SDK
 * retries 429s and 5xx with backoff, which matters on the free tier's low
 * per-minute limits.
 */
export function getGemini(): GoogleGenAI | null {
  assertServer();

  if (aiProvider() !== "gemini") {
    return null;
  }

  if (geminiClient === undefined) {
    const key = apiKey("gemini");
    geminiClient = key ? new GoogleGenAI({ apiKey: key }) : null;
  }

  return geminiClient;
}

/** Override with SECTOR_AI_TRIAGE_MODEL (applies to whichever provider is chosen). */
export function triageModel(): string {
  return process.env.SECTOR_AI_TRIAGE_MODEL?.trim() || DEFAULT_TRIAGE_MODEL[aiProvider()];
}

/**
 * Override with SECTOR_AI_OVERVIEW_MODEL (applies to whichever provider is
 * chosen), e.g. "claude-sonnet-5-5" to halve the Anthropic cost.
 */
export function overviewModel(): string {
  return process.env.SECTOR_AI_OVERVIEW_MODEL?.trim() || DEFAULT_OVERVIEW_MODEL[aiProvider()];
}
