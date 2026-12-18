"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import type { BlockResponse } from "@/lib/moderation";

import { requestJson } from "./request";

interface BlockButtonProps {
  handle: string;
  blocked: boolean;
}

/** Block or unblock a user from their profile page. */
export default function BlockButton({ handle, blocked }: BlockButtonProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    setBusy(true);
    setError(null);

    const result = await requestJson<BlockResponse>(
      `/api/blocks/${encodeURIComponent(handle)}`,
      blocked ? "DELETE" : "PUT"
    );

    setBusy(false);

    if (result.ok) {
      router.refresh();
    } else {
      setError(result.error);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={toggle}
        disabled={busy}
        aria-pressed={blocked}
        className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium disabled:opacity-60 dark:border-zinc-700"
      >
        {blocked ? `Unblock @${handle}` : `Block @${handle}`}
      </button>

      {error && (
        <p role="alert" className="w-full text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
