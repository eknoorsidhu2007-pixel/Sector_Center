/**
 * User posts. Every query runs through the caller's Supabase client, so
 * row-level security decides which posts they see and which they may change.
 * The database also enforces the age gate, the rate limit and cashtags; this
 * module translates its errors into ones the API can show.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { MAX_POSTS_PER_HOUR, type Post, type PostStatus } from "./types";

const MAX_PAGE_SIZE = 100;

/**
 * `posts` reaches `profiles` both directly and through `post_reports`, so the
 * embed names the foreign key it means.
 */
const POST_COLUMNS =
  "id, author_id, body, tickers, status, created_at, edited_at, author:profiles!posts_author_id_fkey(handle, display_name)";

interface PostRow {
  id: string;
  author_id: string;
  body: string;
  tickers: string[];
  status: PostStatus;
  created_at: string;
  edited_at: string | null;
  author: { handle: string | null; display_name: string | null } | null;
}

export class PostRateLimitError extends Error {
  constructor() {
    super(`You can post up to ${MAX_POSTS_PER_HOUR} times an hour. Try again later.`);
  }
}

export class PostingNotAllowedError extends Error {
  constructor() {
    super("Choose a handle before posting");
  }
}

/** Maps the posts trigger's custom SQLSTATEs to typed errors. */
export function postWriteError(action: string, error: { code?: string; message: string }): Error {
  if (error.code === "SC429") {
    return new PostRateLimitError();
  }

  if (error.code === "SC403") {
    return new PostingNotAllowedError();
  }

  return new Error(`${action}: ${error.message}`);
}

function toPost(row: PostRow, viewerId: string | null): Post {
  return {
    id: row.id,
    body: row.body,
    tickers: row.tickers,
    status: row.status,
    createdAt: row.created_at,
    editedAt: row.edited_at,
    author: {
      handle: row.author?.handle ?? "unknown",
      displayName: row.author?.display_name ?? null,
    },
    isOwn: viewerId !== null && row.author_id === viewerId,
  };
}

export async function createPost(
  client: SupabaseClient,
  userId: string,
  body: string
): Promise<Post> {
  const { data, error } = await client
    .from("posts")
    .insert({ author_id: userId, body })
    .select(POST_COLUMNS)
    .single<PostRow>();

  if (error) {
    throw postWriteError("Failed to create post", error);
  }

  return toPost(data, userId);
}

/** Null when the post does not exist or is not the user's. */
export async function updatePost(
  client: SupabaseClient,
  userId: string,
  postId: string,
  body: string
): Promise<Post | null> {
  const { data, error } = await client
    .from("posts")
    .update({ body })
    .eq("id", postId)
    .eq("author_id", userId)
    .select(POST_COLUMNS)
    .maybeSingle<PostRow>();

  if (error) {
    throw postWriteError("Failed to edit post", error);
  }

  return data ? toPost(data, userId) : null;
}

/** False when the post does not exist or is not the user's. */
export async function deletePost(
  client: SupabaseClient,
  userId: string,
  postId: string
): Promise<boolean> {
  const { count, error } = await client
    .from("posts")
    .delete({ count: "exact" })
    .eq("id", postId)
    .eq("author_id", userId);

  if (error) {
    throw new Error(`Failed to delete post: ${error.message}`);
  }

  return (count ?? 0) > 0;
}

export interface PostPageOptions {
  /** The signed-in viewer, to mark their own posts. */
  viewerId: string | null;
  /** Only posts by this author, in every status the viewer may see. */
  authorId?: string;
  /** Only visible posts mentioning any of these tickers. Omit for all visible posts. */
  tickers?: readonly string[];
  /** Keyset position: return only posts strictly older than this one. */
  before?: { createdAt: string; id: string } | null;
  limit: number;
}

/**
 * One newest-first page of posts, paginated on (created_at, id). `before`
 * values must be validated by the caller: they are interpolated into a
 * PostgREST filter, quoted.
 */
export async function listPostPage(
  client: SupabaseClient,
  options: PostPageOptions
): Promise<Post[]> {
  let query = client.from("posts").select(POST_COLUMNS);

  if (options.authorId) {
    query = query.eq("author_id", options.authorId);
  } else {
    query = query.eq("status", "visible");
  }

  if (options.tickers) {
    query = query.overlaps("tickers", [...options.tickers]);
  }

  if (options.before) {
    const at = `"${options.before.createdAt}"`;
    const id = `"${options.before.id}"`;
    query = query.or(`created_at.lt.${at},and(created_at.eq.${at},id.lt.${id})`);
  }

  const { data, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(Math.min(Math.max(options.limit, 1), MAX_PAGE_SIZE))
    .returns<PostRow[]>();

  if (error) {
    throw new Error(`Failed to read posts: ${error.message}`);
  }

  return (data ?? []).map((row) => toPost(row, options.viewerId));
}
