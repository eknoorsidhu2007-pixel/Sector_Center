import type { Metadata } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";

import FeedList from "@/components/feed/FeedList";
import HandleSetup from "@/components/posts/HandleSetup";
import { FIRST_PAGE, getFeedPage, getFeedScope, type FeedScope } from "@/lib/feed";
import type { FeedPage } from "@/lib/feed/types";
import { getPostingState, type PostingState } from "@/lib/profiles";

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

/** Null for signed-out visitors, and when it cannot be read: the feed still loads. */
async function loadPostingState(scope: FeedScope): Promise<PostingState | null> {
  if (!scope.client || !scope.viewerId) {
    return null;
  }

  try {
    return await getPostingState(scope.client, scope.viewerId);
  } catch (error) {
    console.error("Posting state failed to load:", error);
    return null;
  }
}

function Intro({ scope }: { scope: FeedScope }) {
  const { mode, viewer } = scope;

  if (mode === "following") {
    const companies = viewer.followCount === 1 ? "company" : "companies";

    return (
      <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
        SEC filings, AI overviews and posts for the {viewer.followCount} {companies} you follow.
      </p>
    );
  }

  return (
    <>
      <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
        Major SEC 8-K filings, AI overviews and community posts across US-listed companies.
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
            to follow companies, post and get your own feed.
          </p>
        )
      )}
    </>
  );
}

function PostingNotice({ state }: { state: PostingState | null }) {
  if (state?.kind === "needs-setup") {
    return <HandleSetup handle={state.handle} needsBirthYear={state.needsBirthYear} />;
  }

  if (state?.kind === "refused" || state?.kind === "suspended") {
    return (
      <p className="border-b border-zinc-200 py-4 text-sm text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
        {state.kind === "refused"
          ? "Posting isn't available for your account."
          : "Your account can't post right now."}
      </p>
    );
  }

  return null;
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
  const posting = await loadPostingState(scope);

  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-6">
      <h1 className="text-xl font-semibold tracking-tight">
        {scope.mode === "following" ? "Your feed" : "Latest filings"}
      </h1>
      <Intro scope={scope} />

      <PostingNotice state={posting} />

      <FeedList
        mode={scope.mode}
        initialItems={page.items}
        initialCursor={page.nextCursor}
        signedIn={scope.viewer.signedIn}
        composerHandle={posting?.kind === "ready" ? posting.handle : null}
        emptyMessage={
          scope.mode === "following"
            ? "Nothing yet for the companies you follow. New 8-Ks and posts tagging them appear here."
            : "No filings or posts yet."
        }
      />
    </main>
  );
}
