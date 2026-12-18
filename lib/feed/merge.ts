/**
 * Merging feed sources into one newest-first page, and moving each source's
 * cursor position past exactly the rows that page showed.
 */

import type { SourcePosition } from "./cursor";

export type FeedSource = "events" | "overviews" | "posts";

/** A row's keyset position: its timestamp and its tie-breaking key. */
export interface Keyed {
  at: string;
  key: string;
}

export interface MergedEntry {
  source: FeedSource;
  /** Index into that source's fetched rows. */
  index: number;
}

const SOURCES: readonly FeedSource[] = ["events", "overviews", "posts"];

/**
 * The newest `limit` rows across sources. Array sort is stable, so each
 * source keeps its database order on ties, and sources tie in SOURCES order.
 */
export function mergeNewest(
  fetched: Record<FeedSource, readonly Keyed[]>,
  limit: number
): MergedEntry[] {
  return SOURCES.flatMap((source) =>
    fetched[source].map((row, index) => ({ source, index, at: Date.parse(row.at) }))
  )
    .sort((a, b) => b.at - a.at)
    .slice(0, limit)
    .map(({ source, index }) => ({ source, index }));
}

export function countBySource(entries: readonly MergedEntry[]): Record<FeedSource, number> {
  const counts: Record<FeedSource, number> = { events: 0, overviews: 0, posts: 0 };

  for (const entry of entries) {
    counts[entry.source] += 1;
  }

  return counts;
}

/**
 * Where a source stands after a page that showed the first `shown` of its
 * `fetched` rows. A short fetch that was fully shown means the source is done.
 */
export function advance(
  position: SourcePosition,
  fetched: readonly Keyed[],
  shown: number,
  pageSize: number
): SourcePosition {
  if (position === "end" || (shown === fetched.length && fetched.length < pageSize)) {
    return "end";
  }

  if (shown === 0) {
    return position;
  }

  const last = fetched[shown - 1];

  return { at: last.at, key: last.key };
}
