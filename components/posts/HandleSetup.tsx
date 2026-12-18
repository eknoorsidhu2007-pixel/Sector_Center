"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import type { SetHandleResponse } from "@/lib/profiles";

import { requestJson } from "./request";

interface HandleSetupProps {
  /** An existing handle to keep, for accounts created before the age gate. */
  handle: string | null;
  needsBirthYear: boolean;
}

/**
 * Choose a handle before posting. The first time, it also asks for a birth
 * year; the server applies the age rules, so nothing here hints at a cutoff.
 */
export default function HandleSetup({ handle: existing, needsBirthYear }: HandleSetupProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [handle, setHandle] = useState(existing ?? "");
  const [birthYear, setBirthYear] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);

    const result = await requestJson<SetHandleResponse>("/api/profile", "POST", {
      handle,
      birthYear: needsBirthYear ? birthYear : undefined,
    });

    setBusy(false);

    if (result.ok) {
      router.refresh();
      return;
    }

    setError(result.error);

    // An age refusal is permanent; let the page show that state.
    if (result.status === 403) {
      router.refresh();
    }
  }

  if (!open) {
    return (
      <p className="border-b border-zinc-200 py-4 text-sm dark:border-zinc-800">
        Want to post?{" "}
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="font-medium text-blue-600 hover:underline dark:text-blue-400"
        >
          {existing ? "Finish setting up your profile" : "Choose a handle"}
        </button>
      </p>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-3 border-b border-zinc-200 py-4 dark:border-zinc-800">
      <div>
        <label htmlFor="handle-input" className="block text-sm font-medium">
          Handle
        </label>
        <div className="mt-1 flex items-center gap-1 text-sm">
          <span aria-hidden="true" className="text-zinc-500 dark:text-zinc-400">
            @
          </span>
          <input
            id="handle-input"
            required
            minLength={3}
            maxLength={20}
            pattern="[A-Za-z0-9_]{3,20}"
            autoComplete="username"
            value={handle}
            onChange={(event) => setHandle(event.target.value)}
            aria-describedby="handle-hint"
            className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-transparent"
          />
        </div>
        <p id="handle-hint" className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
          3-20 letters, numbers or underscores. Shown on your posts.
        </p>
      </div>

      {needsBirthYear && (
        <div>
          <label htmlFor="birth-year-input" className="block text-sm font-medium">
            Birth year
          </label>
          <input
            id="birth-year-input"
            required
            inputMode="numeric"
            pattern="[0-9]{4}"
            maxLength={4}
            autoComplete="bday-year"
            value={birthYear}
            onChange={(event) => setBirthYear(event.target.value)}
            aria-describedby="birth-year-hint"
            className="mt-1 w-32 rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-transparent"
          />
          <p id="birth-year-hint" className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Used to apply age-appropriate settings. Never shown on your profile.
          </p>
        </div>
      )}

      <div className="flex gap-2">
        <button
          type="submit"
          disabled={busy}
          className="rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900"
        >
          {busy ? "Saving…" : "Save"}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          disabled={busy}
          className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium disabled:opacity-60 dark:border-zinc-700"
        >
          Cancel
        </button>
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </form>
  );
}
