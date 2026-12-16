/**
 * The home feed: SEC 8-K events and AI overviews, newest first.
 *
 * Server-only. Reads the research tables with the service-role client, and
 * the user's follows through their own session (row-level security).
 */

import type { EventImportance } from "../events/eight-k-items";
import { listEventFeedPage, listEventsByIds } from "../events/store";
import { listFollows } from "../follows";
import { listOverviewFeedPage } from "../overview/store";
import type { CompanyOverviewContent, OverviewSource } from "../overview/types";
import { ciksForSymbols } from "../research/symbol-cik";
import { createUserClient, getSignedInUser } from "../supabase/server";
import { encodeCursor, type FeedCursor, type SourcePosition } from "./cursor";
import type { FeedItem, FeedMode, FeedPage } from "./types";

export { decodeCursor, FIRST_PAGE, type FeedCursor } from "./cursor";

const PAGE_SIZE = 20;
const MAX_SOURCES_PER_OVERVIEW = 8;

/**
 * Every 8-K from every listed company is too noisy for a general feed; for
 * companies a user chose to follow, even routine filings are worth seeing.
 */
const MIN_IMPORTANCE: Record<FeedMode, EventImportance> = {
  general: "high",
  following: "low",
};

export interface FeedViewer {
  /** False when Supabase auth is not configured on this deployment. */
  signInAvailable: boolean;
  signedIn: boolean;
  followCount: number;
}

export interface FeedScope {
  mode: FeedMode;
  /** CIKs of followed companies; null for the general feed. */
  ciks: string[] | null;
  viewer: FeedViewer;
}

/** Decides whose feed to show. Signed-in users who follow nothing get the general feed. */
export async function getFeedScope(): Promise<FeedScope> {
  const supabase = await createUserClient();
  const general = (viewer: FeedViewer): FeedScope => ({ mode: "general", ciks: null, viewer });

  if (!supabase) {
    return general({ signInAvailable: false, signedIn: false, followCount: 0 });
  }

  const user = await getSignedInUser(supabase);

  if (!user) {
    return general({ signInAvailable: true, signedIn: false, followCount: 0 });
  }

  const follows = await listFollows(supabase, user.id);
  const viewer = { signInAvailable: true, signedIn: true, followCount: follows.length };

  if (follows.length === 0) {
    return general(viewer);
  }

  const ciks = await ciksForSymbols(follows.map((follow) => follow.ticker));

  return { mode: "following", ciks: [...new Set(ciks.values())], viewer };
}

function citedEventIds(overview: CompanyOverviewContent): string[] {
  return [...overview.recentDevelopments, ...overview.catalysts, ...overview.risks].flatMap(
    (point) => point.eventIds
  );
}

function before(position: SourcePosition): { at: string; key: string } | null {
  return typeof position === "object" ? position : null;
}

/**
 * Where a source stands after a page that showed the first `shown` of its
 * `fetched` rows. A short fetch that was fully shown means the source is done.
 */
function advance(
  position: SourcePosition,
  fetched: readonly { at: string; key: string }[],
  shown: number
): SourcePosition {
  if (position === "end" || (shown === fetched.length && fetched.length < PAGE_SIZE)) {
    return "end";
  }

  if (shown === 0) {
    return position;
  }

  const last = fetched[shown - 1];

  return { at: last.at, key: last.key };
}

export async function getFeedPage(scope: FeedScope, cursor: FeedCursor): Promise<FeedPage> {
  if (scope.ciks?.length === 0) {
    return { items: [], nextCursor: null };
  }

  const ciks = scope.ciks ?? undefined;
  const eventsBefore = before(cursor.events);
  const overviewsBefore = before(cursor.overviews);

  const [events, overviews] = await Promise.all([
    cursor.events === "end"
      ? []
      : listEventFeedPage({
          ciks,
          minImportance: MIN_IMPORTANCE[scope.mode],
          before: eventsBefore && { occurredAt: eventsBefore.at, id: eventsBefore.key },
          limit: PAGE_SIZE,
        }),
    cursor.overviews === "end"
      ? []
      : listOverviewFeedPage({
          ciks,
          before: overviewsBefore && { generatedAt: overviewsBefore.at, cik: overviewsBefore.key },
          limit: PAGE_SIZE,
        }),
  ]);

  const eventKeys = events.map((event) => ({ at: event.occurredAt, key: event.id }));
  const overviewKeys = overviews.map((row) => ({ at: row.generated_at, key: row.cik }));

  // Array sort is stable, so each source keeps its database order on ties.
  const merged = [
    ...events.map((event, index) => ({ source: "events" as const, index, at: event.occurredAt })),
    ...overviews.map((row, index) => ({ source: "overviews" as const, index, at: row.generated_at })),
  ]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, PAGE_SIZE);

  const shownOverviews = merged
    .filter((entry) => entry.source === "overviews")
    .map((entry) => overviews[entry.index]);
  const cited = await listEventsByIds([
    ...new Set(shownOverviews.flatMap((row) => citedEventIds(row.overview))),
  ]);

  const items: FeedItem[] = merged.map((entry) => {
    if (entry.source === "events") {
      const event = events[entry.index];
      return { kind: "event", key: `event:${event.id}`, at: event.occurredAt, event };
    }

    const row = overviews[entry.index];
    const ids = new Set(citedEventIds(row.overview));
    const sources: OverviewSource[] = cited
      .filter((event) => ids.has(event.id))
      .slice(0, MAX_SOURCES_PER_OVERVIEW)
      .map((event) => ({
        id: event.id,
        title: event.title,
        url: event.url,
        occurredAt: event.occurred_at,
      }));

    return {
      kind: "overview",
      key: `overview:${row.cik}:${row.generated_at}`,
      at: row.generated_at,
      ticker: row.ticker,
      companyName: row.company_name,
      overview: row.overview,
      sources,
    };
  });

  const shownEvents = merged.length - shownOverviews.length;

  return {
    items,
    nextCursor: encodeCursor({
      events: advance(cursor.events, eventKeys, shownEvents),
      overviews: advance(cursor.overviews, overviewKeys, shownOverviews.length),
    }),
  };
}
