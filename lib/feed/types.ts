import type { CompanyEvent } from "../events/types";
import type { CompanyOverviewContent, OverviewSource } from "../overview/types";
import type { Post } from "../posts/types";

/**
 * "following": events, overviews and posts tagging the companies the user
 * follows. "general": the latest high-importance events, all overviews and
 * all public posts, for signed-out visitors and users who follow nothing yet.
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

export interface FeedPostItem {
  kind: "post";
  key: string;
  at: string;
  post: Post;
}

export type FeedItem = FeedEventItem | FeedOverviewItem | FeedPostItem;

export function postFeedItem(post: Post): FeedPostItem {
  return { kind: "post", key: `post:${post.id}`, at: post.createdAt, post };
}

export interface FeedPage {
  items: FeedItem[];
  /** Opaque; pass back as `?cursor=` for the next page. Null at the end. */
  nextCursor: string | null;
}

export interface FeedResponse extends FeedPage {
  mode: FeedMode;
}
