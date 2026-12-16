/**
 * The feed cursor: where the reader is in each source.
 *
 * Events and overviews come from two tables, so each keeps its own keyset
 * position. A page merges both by time; a source's position only advances
 * past the rows that page actually showed, so nothing is skipped or repeated.
 *
 * The cursor round-trips through the browser, and its values end up inside
 * PostgREST filters, so decoding validates every field strictly.
 */

import { z } from "zod";

/** Timestamps exactly as Postgres returns them, e.g. 2026-12-16T12:00:00+00:00. */
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;
const EVENT_ID = /^[a-z0-9-]{1,20}:[A-Za-z0-9-]{1,40}$/;
const CIK = /^[0-9]{10}$/;

const MAX_ENCODED_LENGTH = 512;

const position = (key: RegExp) =>
  z.union([
    z.literal("start"),
    z.literal("end"),
    z.object({ at: z.string().regex(TIMESTAMP), key: z.string().regex(key) }).strict(),
  ]);

const CursorSchema = z
  .object({ events: position(EVENT_ID), overviews: position(CIK) })
  .strict();

export type SourcePosition = "start" | "end" | { at: string; key: string };

export interface FeedCursor {
  events: SourcePosition;
  overviews: SourcePosition;
}

export const FIRST_PAGE: FeedCursor = { events: "start", overviews: "start" };

export function encodeCursor(cursor: FeedCursor): string | null {
  if (cursor.events === "end" && cursor.overviews === "end") {
    return null;
  }

  return Buffer.from(JSON.stringify(cursor)).toString("base64url");
}

/** Null when the cursor is malformed or has been tampered with. */
export function decodeCursor(raw: string): FeedCursor | null {
  if (raw.length > MAX_ENCODED_LENGTH || !/^[A-Za-z0-9_-]+$/.test(raw)) {
    return null;
  }

  try {
    const parsed = CursorSchema.safeParse(
      JSON.parse(Buffer.from(raw, "base64url").toString("utf8"))
    );

    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
