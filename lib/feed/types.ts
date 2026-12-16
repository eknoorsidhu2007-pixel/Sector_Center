import type { CompanyEvent } from "../events/types";
import type { CompanyOverviewContent, OverviewSource } from "../overview/types";

/**
 * "following": events and overviews for the companies the user follows.
 * "general": the latest high-importance events and all overviews, for
 * signed-out visitors and users who follow nothing yet.
 */
export type FeedMode = "following" | "general";

export interface FeedEventItem {
  kind: "event";
  /** Unique across item kinds, for React keys. */
  key: string;
  at: string;
  event: CompanyEvent;
}

export interface FeedOverviewItem {
  kind: "overview";
  key: string;
  at: string;
  ticker: string | null;
  companyName: string;
  overview: CompanyOverviewContent;
  sources: OverviewSource[];
}

export type FeedItem = FeedEventItem | FeedOverviewItem;

export interface FeedPage {
  items: FeedItem[];
  /** Opaque; pass back as `?cursor=` for the next page. Null at the end. */
  nextCursor: string | null;
}

export interface FeedResponse extends FeedPage {
  mode: FeedMode;
}
