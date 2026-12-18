import type { SupabaseClient } from "@supabase/supabase-js";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, unstable_rethrow } from "next/navigation";

import FeedList from "@/components/feed/FeedList";
import BlockButton from "@/components/posts/BlockButton";
import PrivacyToggle from "@/components/posts/PrivacyToggle";
import { FIRST_PROFILE_PAGE, getProfilePostsPage } from "@/lib/feed";
import type { FeedPage } from "@/lib/feed/types";
import { formatDateValue } from "@/lib/format";
import { isBlocking } from "@/lib/moderation";
import { getProfileByHandle, normalizeHandle, type PublicProfile } from "@/lib/profiles";
import { createUserClient, getSignedInUser } from "@/lib/supabase/server";

export async function generateMetadata(props: PageProps<"/u/[handle]">): Promise<Metadata> {
  const handle = normalizeHandle((await props.params).handle);

  return { title: handle ? `@${handle} | Sector Center` : "Profile Not Found | Sector Center" };
}

interface LoadedProfile {
  profile: PublicProfile;
  viewerId: string | null;
  isOwner: boolean;
  blockedByViewer: boolean;
  /** Null when the posts are not shown (private, suspended or blocked). */
  page: FeedPage | null;
}

async function loadProfile(
  supabase: SupabaseClient,
  handle: string
): Promise<LoadedProfile | "missing" | null> {
  try {
    const [profile, viewer] = await Promise.all([
      getProfileByHandle(supabase, handle),
      getSignedInUser(supabase),
    ]);

    if (!profile) {
      return "missing";
    }

    const viewerId = viewer?.id ?? null;
    const isOwner = viewerId === profile.id;
    const blockedByViewer =
      viewerId !== null && !isOwner ? await isBlocking(supabase, viewerId, profile.id) : false;
    const hidden =
      !isOwner && (profile.status === "banned" || profile.isPrivate || blockedByViewer);

    return {
      profile,
      viewerId,
      isOwner,
      blockedByViewer,
      page: hidden
        ? null
        : await getProfilePostsPage(supabase, viewerId, profile.id, FIRST_PROFILE_PAGE),
    };
  } catch (error) {
    unstable_rethrow(error);
    console.error(`Profile @${handle} failed to load:`, error);
    return null;
  }
}

function hiddenReason({ profile, isOwner, blockedByViewer }: LoadedProfile): string | null {
  if (isOwner) {
    return null;
  }

  if (profile.status === "banned") {
    return "This account has been suspended.";
  }

  if (blockedByViewer) {
    return `You blocked @${profile.handle}. Unblock to see their posts.`;
  }

  return profile.isPrivate ? "This account is private." : null;
}

export default async function ProfilePage(props: PageProps<"/u/[handle]">) {
  const handle = normalizeHandle((await props.params).handle);

  if (!handle) {
    notFound();
  }

  const supabase = await createUserClient();

  if (!supabase) {
    notFound();
  }

  const loaded = await loadProfile(supabase, handle);

  if (loaded === "missing") {
    notFound();
  }

  if (!loaded) {
    return (
      <main className="mx-auto w-full max-w-2xl px-4 py-6">
        <h1 className="text-xl font-semibold tracking-tight">@{handle}</h1>
        <p role="alert" className="mt-4 text-sm text-red-600">
          This profile is unavailable right now. Try again in a moment.
        </p>
      </main>
    );
  }

  const { profile, viewerId, isOwner, blockedByViewer, page } = loaded;
  const reason = hiddenReason(loaded);

  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-6">
      <nav aria-label="Breadcrumb" className="mb-6">
        <Link
          href="/feed"
          className="text-sm text-zinc-400 transition hover:text-zinc-600 dark:text-zinc-500 dark:hover:text-zinc-300"
        >
          &larr; Feed
        </Link>
      </nav>

      <header className="border-b border-zinc-200 pb-4 dark:border-zinc-800">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 className="text-xl font-semibold tracking-tight">
            {profile.displayName ?? `@${profile.handle}`}
          </h1>
          {profile.displayName && (
            <span className="text-sm text-zinc-500 dark:text-zinc-400">@{profile.handle}</span>
          )}
        </div>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Joined {formatDateValue(profile.createdAt)}
        </p>

        {(isOwner || viewerId) && (
          <div className="mt-4">
            {isOwner ? (
              <PrivacyToggle isPrivate={profile.isPrivate} />
            ) : (
              <BlockButton handle={profile.handle} blocked={blockedByViewer} />
            )}
          </div>
        )}
      </header>

      {page ? (
        <FeedList
          endpoint={`/api/users/${encodeURIComponent(profile.handle)}/posts`}
          initialItems={page.items}
          initialCursor={page.nextCursor}
          signedIn={viewerId !== null}
          emptyMessage={isOwner ? "You haven't posted yet." : "No posts yet."}
        />
      ) : (
        <p className="py-10 text-center text-sm text-zinc-500 dark:text-zinc-400">{reason}</p>
      )}
    </main>
  );
}
