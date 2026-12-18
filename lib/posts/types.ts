/** Mirrors the posts_body_length check in the user-posts migration. */
export const MAX_POST_LENGTH = 1000;

/** Enforced by the posts insert trigger; here only for messages. */
export const MAX_POSTS_PER_HOUR = 10;

/**
 * visible: public. hidden: auto-hidden by reports, awaiting admin review.
 * removed: taken down by an admin. Authors still see their own.
 */
export type PostStatus = "visible" | "hidden" | "removed";

export interface PostAuthor {
  handle: string;
  displayName: string | null;
}

export interface Post {
  id: string;
  body: string;
  /** Cashtags in the body, uppercased, as stored by the database. */
  tickers: string[];
  status: PostStatus;
  createdAt: string;
  editedAt: string | null;
  author: PostAuthor;
  /** True when the viewer wrote it; decides which actions to show. */
  isOwn: boolean;
}

export interface PostResponse {
  post: Post;
}
