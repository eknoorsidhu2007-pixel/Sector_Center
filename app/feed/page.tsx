import type { Metadata } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";

import FeedList from "@/components/feed/FeedList";
import { FIRST_PAGE, getFeedPage, getFeedScope, type FeedScope } from "@/lib/feed";
import type { FeedPage } from "@/lib/feed/types";

export const metadata: Metadata = {
  title: "Feed | Sector Center",
};

async function loadFirstPage(): Promise<{ scope: FeedScope; page: FeedPage } | null> {
  try {
    const scope = await getFeedScope();
    return { scope, page: await getFeedPage(scope, FIRST_PAGE) };
  } catch (error) {
    unstable_rethrow(error);
    console.error("Feed page failed to load:", error);
    return null;
  }
}

function Intro({ scope }: { scope: FeedScope }) {
  const { mode, viewer } = scope;

  if (mode === "following") {
    const companies = viewer.followCount === 1 ? "company" : "companies";

    return (
      <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
        SEC filings and AI overviews for the {viewer.followCount} {companies} you follow.
      </p>
    );
  }

  return (
    <>
      <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
        Major SEC 8-K filings and AI overviews across US-listed companies.
      </p>

      {viewer.signedIn ? (
        <p className="mt-3 text-sm">
          You aren&apos;t following any companies yet. Use Follow on a stock page to build
          your own feed.
        </p>
      ) : (
        viewer.signInAvailable && (
          <p className="mt-3 text-sm">
            <Link
              href={`/sign-in?next=${encodeURIComponent("/feed")}`}
              className="font-medium text-blue-600 hover:underline dark:text-blue-400"
            >
              Sign in
            </Link>{" "}
            to follow companies and get your own feed.
          </p>
        )
      )}
    </>
  );
}

export default async function FeedPage() {
  const loaded = await loadFirstPage();

  if (!loaded) {
    return (
      <main className="mx-auto w-full max-w-2xl px-4 py-6">
        <h1 className="text-xl font-semibold tracking-tight">Feed</h1>
        <p role="alert" className="mt-4 text-sm text-red-600">
          The feed is unavailable right now. Try again in a moment.
        </p>
      </main>
    );
  }

  const { scope, page } = loaded;

  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-6">
      <h1 className="text-xl font-semibold tracking-tight">
        {scope.mode === "following" ? "Your feed" : "Latest filings"}
      </h1>
      <Intro scope={scope} />

      <FeedList
        mode={scope.mode}
        initialItems={page.items}
        initialCursor={page.nextCursor}
        emptyMessage={
          scope.mode === "following"
            ? "No filings yet for the companies you follow. New 8-Ks appear here as they are collected."
            : "No filings have been collected yet."
        }
      />
    </main>
  );
}
