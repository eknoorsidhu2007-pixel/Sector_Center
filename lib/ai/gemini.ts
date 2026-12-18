/**
 * Structured JSON output from Gemini, validated against the same zod schemas
 * the Anthropic path uses, so callers get identical shapes from either
 * provider. Server-only.
 */

import type { GoogleGenAI } from "@google/genai";
import { z } from "zod";

export type GeminiJsonOutcome<T> =
  | { kind: "ok"; data: T; model: string }
  | { kind: "declined"; reason: string };

export interface GeminiJsonRequest<T> {
  model: string;
  system: string;
  prompt: string;
  schema: z.ZodType<T>;
  /** Includes thinking tokens on thinking models, so leave generous room. */
  maxOutputTokens: number;
}

/**
 * JSON Schema for Gemini's `responseJsonSchema`. Gemini supports only a subset
 * of JSON Schema, so this drops the `$schema` marker and rewrites
 * `type: ["number", "null"]` (how zod writes `.nullable()`) as `anyOf`, which
 * is on Gemini's supported list.
 */
export function toGeminiJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const json = geminiCompatible(z.toJSONSchema(schema)) as Record<string, unknown>;
  delete json.$schema;
  return json;
}

function geminiCompatible(node: unknown): unknown {
  if (Array.isArray(node)) {
    return node.map(geminiCompatible);
  }

  if (node === null || typeof node !== "object") {
    return node;
  }

  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    out[key] = geminiCompatible(value);
  }

  if (Array.isArray(out.type)) {
    const { type, ...rest } = out;
    return { ...rest, anyOf: (type as unknown[]).map((t) => ({ type: t })) };
  }

  return out;
}

/**
 * Throws on API and network errors (after the SDK's own retries) so callers
 * can leave the work for the next pass. A safety block, a cut-off answer or
 * JSON that does not match the schema comes back as "declined", the same way
 * an Anthropic refusal or unparsed output does.
 */
export async function generateGeminiJson<T>(
  client: GoogleGenAI,
  request: GeminiJsonRequest<T>
): Promise<GeminiJsonOutcome<T>> {
  const response = await client.models.generateContent({
    model: request.model,
    contents: request.prompt,
    config: {
      systemInstruction: request.system,
      maxOutputTokens: request.maxOutputTokens,
      responseMimeType: "application/json",
      responseJsonSchema: toGeminiJsonSchema(request.schema),
    },
  });

  const blocked = response.promptFeedback?.blockReason;
  if (blocked) {
    return { kind: "declined", reason: `prompt blocked (${blocked})` };
  }

  const finishReason = response.candidates?.[0]?.finishReason;
  if (finishReason && finishReason !== "STOP") {
    return { kind: "declined", reason: `finish reason ${finishReason}` };
  }

  const text = response.text;
  if (!text) {
    return { kind: "declined", reason: "empty response" };
  }

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { kind: "declined", reason: "response was not valid JSON" };
  }

  const parsed = request.schema.safeParse(json);
  if (!parsed.success) {
    return { kind: "declined", reason: "response did not match the schema" };
  }

  return { kind: "ok", data: parsed.data, model: response.modelVersion || request.model };
}
