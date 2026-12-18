/**
 * The home feed: SEC 8-K events, AI overviews and user posts, newest first.
 *
 * Server-only. Reads the research tables with the service-role client, and
 * the user's follows and posts through their own session (row-level security).
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import type { EventImportance } from "../events/eight-k-items";
import { listEventFeedPage, listEventsByIds } from "../events/store";
import { listFollows } from "../follows";
import { listOverviewFeedPage } from "../overview/store";
import type { CompanyOverviewContent, OverviewSource } from "../overview/types";
import { listPostPage } from "../posts";
import { ciksForSymbols } from "../research/symbol-cik";
import { createUserClient, getSignedInUser } from "../supabase/server";
import { encodeCursor, type FeedCursor, type SourcePosition } from "./cursor";
import { advance, countBySource, mergeNewest } from "./merge";
import { postFeedItem, type FeedItem, type FeedMode, type FeedPage } from "./types";

export { decodeCursor, FIRST_PAGE, FIRST_PROFILE_PAGE, type FeedCursor } from "./cursor";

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
  /** Followed tickers, matched against post cashtags; null for the general feed. */
  tickers: string[] | null;
  viewer: FeedViewer;
  viewerId: string | null;
  /** The viewer's session client, for posts. Null when auth is not configured. */
  client: SupabaseClient | null;
}

/** Decides whose feed to show. Signed-in users who follow nothing get the general feed. */
export async function getFeedScope(): Promise<FeedScope> {
  const supabase = await createUserClient();
  const general = (viewer: FeedViewer, viewerId: string | null = null): FeedScope => ({
    mode: "general",
    ciks: null,
    tickers: null,
    viewer,
    viewerId,
    client: supabase,
  });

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
    return general(viewer, user.id);
  }

  const tickers = follows.map((follow) => follow.ticker);
  const ciks = await ciksForSymbols(tickers);

  return {
    mode: "following",
    ciks: [...new Set(ciks.values())],
    tickers,
    viewer,
    viewerId: user.id,
    client: supabase,
  };
}

function citedEventIds(overview: CompanyOverviewContent): string[] {
  return [...overview.recentDevelopments, ...overview.catalysts, ...overview.risks].flatMap(
    (point) => point.eventIds
  );
}

function before(position: SourcePosition): { at: string; key: string } | null {
  return typeof position === "object" ? position : null;
}

export async function getFeedPage(scope: FeedScope, cursor: FeedCursor): Promise<FeedPage> {
  const { client } = scope;
  // Followed symbols with no SEC filer (ETFs) have no filings, but can have posts.
  const noFilings = scope.ciks?.length === 0;
  const position: FeedCursor = {
    events: noFilings ? "end" : cursor.events,
    overviews: noFilings ? "end" : cursor.overviews,
    posts: client ? cursor.posts : "end",
  };

  const ciks = scope.ciks ?? undefined;
  const eventsBefore = before(position.events);
  const overviewsBefore = before(position.overviews);
  const postsBefore = before(position.posts);

  const [events, overviews, posts] = await Promise.all([
    position.events === "end"
      ? []
      : listEventFeedPage({
          ciks,
          minImportance: MIN_IMPORTANCE[scope.mode],
          before: eventsBefore && { occurredAt: eventsBefore.at, id: eventsBefore.key },
          limit: PAGE_SIZE,
        }),
    position.overviews === "end"
      ? []
      : listOverviewFeedPage({
          ciks,
          before: overviewsBefore && { generatedAt: overviewsBefore.at, cik: overviewsBefore.key },
          limit: PAGE_SIZE,
        }),
    position.posts === "end" || !client
      ? []
      : listPostPage(client, {
          viewerId: scope.viewerId,
          tickers: scope.tickers ?? undefined,
          before: postsBefore && { createdAt: postsBefore.at, id: postsBefore.key },
          limit: PAGE_SIZE,
        }).catch((error: unknown) => {
          // Filings are the core of the feed; keep serving them without posts.
          console.error("Feed posts failed to load:", error);
          return [];
        }),
  ]);

  const fetched = {
    events: events.map((event) => ({ at: event.occurredAt, key: event.id })),
    overviews: overviews.map((row) => ({ at: row.generated_at, key: row.cik })),
    posts: posts.map((post) => ({ at: post.createdAt, key: post.id })),
  };
  const merged = mergeNewest(fetched, PAGE_SIZE);
  const shown = countBySource(merged);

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

    if (entry.source === "posts") {
      return postFeedItem(posts[entry.index]);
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

  return {
    items,
    nextCursor: encodeCursor({
      events: advance(position.events, fetched.events, shown.events, PAGE_SIZE),
      overviews: advance(position.overviews, fetched.overviews, shown.overviews, PAGE_SIZE),
      posts: advance(position.posts, fetched.posts, shown.posts, PAGE_SIZE),
    }),
  };
}

/**
 * One page of a profile's post history. Row-level security decides what the
 * viewer sees: every post when it is their own profile, otherwise only
 * visible posts from a public, unblocked author.
 */
export async function getProfilePostsPage(
  client: SupabaseClient,
  viewerId: string | null,
  authorId: string,
  cursor: FeedCursor
): Promise<FeedPage> {
  const postsBefore = before(cursor.posts);
  const posts =
    cursor.posts === "end"
      ? []
      : await listPostPage(client, {
          viewerId,
          authorId,
          before: postsBefore && { createdAt: postsBefore.at, id: postsBefore.key },
          limit: PAGE_SIZE,
        });

  const fetched = posts.map((post) => ({ at: post.createdAt, key: post.id }));

  return {
    items: posts.map(postFeedItem),
    nextCursor: encodeCursor({
      events: "end",
      overviews: "end",
      posts: advance(cursor.posts, fetched, posts.length, PAGE_SIZE),
    }),
  };
}
