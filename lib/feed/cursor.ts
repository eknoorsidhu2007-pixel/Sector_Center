/**
 * The feed cursor: where the reader is in each source.
 *
 * Events, overviews and posts come from three tables, so each keeps its own
 * keyset position. A page merges them by time; a source's position only
 * advances past the rows that page actually showed, so nothing is skipped or
 * repeated.
 *
 * The cursor round-trips through the browser, and its values end up inside
 * PostgREST filters, so decoding validates every field strictly.
 */

import { z } from "zod";

import { UUID_PATTERN } from "../validation";

/** Timestamps exactly as Postgres returns them, e.g. 2026-12-16T12:00:00+00:00. */
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;
const CIK = /^[0-9]{10}$/;

/**
 * Event ids are "<source>:<the source's own id>", and source ids vary widely
 * (SEC accession numbers, contract award ids, court docket numbers with
 * spaces, commas and parentheses). The cursor carries them base64url-encoded.
 */
const ENCODED_EVENT_ID = /^[A-Za-z0-9_-]{4,400}$/;
const EVENT_ID = /^[a-z0-9_-]{1,32}:./;
const MAX_EVENT_ID_LENGTH = 256;
/** A decoded id is double-quoted inside a PostgREST filter; these could break out. */
const UNSAFE_IN_FILTER = /["\\\u0000-\u001f\u007f]/;

const MAX_ENCODED_LENGTH = 1024;

const position = (key: RegExp) =>
  z.union([
    z.literal("start"),
    z.literal("end"),
    z.object({ at: z.string().regex(TIMESTAMP), key: z.string().regex(key) }).strict(),
  ]);

const CursorSchema = z
  .object({
    events: position(ENCODED_EVENT_ID),
    overviews: position(CIK),
    posts: position(UUID_PATTERN),
  })
  .strict();

export type SourcePosition = "start" | "end" | { at: string; key: string };

export interface FeedCursor {
  events: SourcePosition;
  overviews: SourcePosition;
  posts: SourcePosition;
}

export const FIRST_PAGE: FeedCursor = { events: "start", overviews: "start", posts: "start" };

/** A profile's post history uses the same cursor with only posts in play. */
export const FIRST_PROFILE_PAGE: FeedCursor = { events: "end", overviews: "end", posts: "start" };

function encodeEventId(id: string): string {
  return Buffer.from(id, "utf8").toString("base64url");
}

/** Null unless `encoded` is the canonical encoding of a well-formed, filter-safe id. */
function decodeEventId(encoded: string): string | null {
  const id = Buffer.from(encoded, "base64url").toString("utf8");

  if (
    id.length > MAX_EVENT_ID_LENGTH ||
    !EVENT_ID.test(id) ||
    UNSAFE_IN_FILTER.test(id) ||
    encodeEventId(id) !== encoded
  ) {
    return null;
  }

  return id;
}

export function encodeCursor(cursor: FeedCursor): string | null {
  if (cursor.events === "end" && cursor.overviews === "end" && cursor.posts === "end") {
    return null;
  }

  const events =
    typeof cursor.events === "object"
      ? { at: cursor.events.at, key: encodeEventId(cursor.events.key) }
      : cursor.events;

  return Buffer.from(
    JSON.stringify({ events, overviews: cursor.overviews, posts: cursor.posts })
  ).toString("base64url");
}

/** Null when the cursor is malformed or has been tampered with. */
export function decodeCursor(raw: string): FeedCursor | null {
  if (raw.length > MAX_ENCODED_LENGTH || !/^[A-Za-z0-9_-]+$/.test(raw)) {
    return null;
  }

  let parsed;

  try {
    parsed = CursorSchema.safeParse(JSON.parse(Buffer.from(raw, "base64url").toString("utf8")));
  } catch {
    return null;
  }

  if (!parsed.success) {
    return null;
  }

  const { events, overviews, posts } = parsed.data;

  if (typeof events !== "object") {
    return { events, overviews, posts };
  }

  const id = decodeEventId(events.key);

  return id ? { events: { at: events.at, key: id }, overviews, posts } : null;
}
