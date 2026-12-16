"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import type { FollowKind, FollowStateResponse } from "@/lib/follows";

interface FollowButtonProps {
  symbol: string;
}

type State =
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "ready"; data: FollowStateResponse };

async function readError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: string };
    return body.error ?? "Something went wrong";
  } catch {
    return "Something went wrong";
  }
}

/**
 * Follow / unfollow a company, and mark it as held. Functional and lightly
 * styled on purpose; visual design is done separately.
 */
export default function FollowButton({ symbol }: FollowButtonProps) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    fetch(`/api/follows/${encodeURIComponent(symbol)}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(await readError(response));
        }
        return (await response.json()) as FollowStateResponse;
      })
      .then((data) =>
        setState(data.available ? { kind: "ready", data } : { kind: "unavailable" })
      )
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          console.error("Follow status failed:", error);
          setState({ kind: "unavailable" });
        }
      });

    return () => controller.abort();
  }, [symbol]);

  async function save(next: FollowKind | null) {
    setSaving(true);
    setMessage(null);

    try {
      const response = await fetch(`/api/follows/${encodeURIComponent(symbol)}`, {
        method: next ? "PUT" : "DELETE",
        headers: next ? { "Content-Type": "application/json" } : undefined,
        body: next ? JSON.stringify({ kind: next }) : undefined,
      });

      if (!response.ok) {
        setMessage(await readError(response));
        return;
      }

      const data = (await response.json()) as FollowStateResponse;
      setState({ kind: "ready", data });
    } catch {
      setMessage("Couldn't reach the server. Try again.");
    } finally {
      setSaving(false);
    }
  }

  if (state.kind !== "ready") {
    // Hidden while loading, and when sign-in is not configured.
    return null;
  }

  const { signedIn, follow } = state.data;

  if (!signedIn) {
    const next = `/stocks/${encodeURIComponent(symbol)}`;

    return (
      <Link
        href={`/sign-in?next=${encodeURIComponent(next)}`}
        className="inline-flex rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium dark:border-zinc-700"
      >
        Follow
      </Link>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={() => save(follow ? null : "watching")}
        disabled={saving}
        aria-pressed={follow !== null}
        className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium disabled:opacity-60 dark:border-zinc-700"
      >
        {follow ? "Following" : "Follow"}
      </button>

      {follow && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={follow.kind === "holding"}
            disabled={saving}
            onChange={(event) =>
              save(event.target.checked ? "holding" : "watching")
            }
          />
          I hold this
        </label>
      )}

      {message && (
        <p role="alert" className="w-full text-sm text-red-600">
          {message}
        </p>
      )}
    </div>
  );
}
