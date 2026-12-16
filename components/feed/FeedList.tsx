"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { FeedItem, FeedMode, FeedResponse } from "@/lib/feed/types";

import EventCard from "./EventCard";
import OverviewCard from "./OverviewCard";

interface FeedListProps {
  mode: FeedMode;
  initialItems: FeedItem[];
  initialCursor: string | null;
  emptyMessage: string;
}

type Status = "idle" | "loading" | "error" | "stale";

/** Start loading this far before the reader reaches the end of the list. */
const PRELOAD_MARGIN = "800px 0px";

/**
 * The feed list. The server renders the first page; later pages load as the
 * reader nears the bottom, with a button as the fallback.
 */
export default function FeedList({
  mode,
  initialItems,
  initialCursor,
  emptyMessage,
}: FeedListProps) {
  const [items, setItems] = useState(initialItems);
  const [cursor, setCursor] = useState(initialCursor);
  const [status, setStatus] = useState<Status>("idle");
  const loadingRef = useRef(false);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const loadMore = useCallback(async () => {
    if (!cursor || loadingRef.current) {
      return;
    }

    loadingRef.current = true;
    setStatus("loading");

    try {
      const response = await fetch(`/api/feed?cursor=${encodeURIComponent(cursor)}`, {
        cache: "no-store",
      });

      if (!response.ok) {
        throw new Error(`Feed request failed with ${response.status}`);
      }

      const page = (await response.json()) as FeedResponse;

      // Signed in or out in another tab: this cursor belongs to the old feed.
      if (page.mode !== mode) {
        setStatus("stale");
        return;
      }

      setItems((current) => {
        const seen = new Set(current.map((item) => item.key));
        return [...current, ...page.items.filter((item) => !seen.has(item.key))];
      });
      setCursor(page.nextCursor);
      setStatus("idle");
    } catch (error) {
      console.error("Loading more of the feed failed:", error);
      setStatus("error");
    } finally {
      loadingRef.current = false;
    }
  }, [cursor, mode]);

  useEffect(() => {
    const sentinel = sentinelRef.current;

    if (!sentinel || !cursor || status === "error" || status === "stale") {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void loadMore();
        }
      },
      { rootMargin: PRELOAD_MARGIN }
    );

    observer.observe(sentinel);

    return () => observer.disconnect();
  }, [cursor, loadMore, status]);

  if (items.length === 0 && !cursor) {
    return (
      <p className="py-10 text-center text-sm text-zinc-500 dark:text-zinc-400">{emptyMessage}</p>
    );
  }

  return (
    <>
      <div role="feed" aria-busy={status === "loading"}>
        {items.map((item, index) => {
          const titleId = `feed-item-${index}`;

          return (
            <article
              key={item.key}
              aria-labelledby={titleId}
              aria-posinset={index + 1}
              aria-setsize={cursor ? -1 : items.length}
              className="border-b border-zinc-200 py-4 dark:border-zinc-800"
            >
              {item.kind === "event" ? (
                <EventCard event={item.event} titleId={titleId} />
              ) : (
                <OverviewCard item={item} titleId={titleId} />
              )}
            </article>
          );
        })}
      </div>

      <div ref={sentinelRef} className="py-6 text-center text-sm text-zinc-500 dark:text-zinc-400">
        {status === "error" && (
          <p role="alert">
            Couldn&apos;t load more.{" "}
            <button
              type="button"
              onClick={() => void loadMore()}
              className="font-medium text-blue-600 underline dark:text-blue-400"
            >
              Try again
            </button>
          </p>
        )}

        {status === "stale" && (
          <p role="alert">
            Your feed changed.{" "}
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="font-medium text-blue-600 underline dark:text-blue-400"
            >
              Reload
            </button>
          </p>
        )}

        {status === "loading" && <p>Loading…</p>}

        {status === "idle" && cursor && (
          <button
            type="button"
            onClick={() => void loadMore()}
            className="rounded-md border border-zinc-300 px-3 py-1.5 font-medium dark:border-zinc-700"
          >
            Load more
          </button>
        )}

        {!cursor && <p>You&apos;re all caught up.</p>}
      </div>
    </>
  );
}
