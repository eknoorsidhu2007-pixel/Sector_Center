"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import type { PrivacyResponse } from "@/lib/profiles";

import { requestJson } from "./request";

interface PrivacyToggleProps {
  isPrivate: boolean;
}

/** On your own profile: switch between public posts and posts only you can see. */
export default function PrivacyToggle({ isPrivate }: PrivacyToggleProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    setBusy(true);
    setError(null);

    const result = await requestJson<PrivacyResponse>("/api/profile", "PATCH", {
      isPrivate: !isPrivate,
    });

    setBusy(false);

    if (result.ok) {
      router.refresh();
    } else {
      setError(result.error);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <span className="text-zinc-500 dark:text-zinc-400">
        {isPrivate
          ? "Your profile is private. Only you can see your posts."
          : "Your profile is public. Anyone can see your posts."}
      </span>
      <button
        type="button"
        onClick={toggle}
        disabled={busy}
        className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium disabled:opacity-60 dark:border-zinc-700"
      >
        {isPrivate ? "Make public" : "Make private"}
      </button>

      {error && (
        <p role="alert" className="w-full text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
