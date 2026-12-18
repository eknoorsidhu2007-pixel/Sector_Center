"use client";

import { useState, type FormEvent } from "react";

import { normalizePostBody, postLength, validatePostBody } from "@/lib/posts/text";
import { MAX_POST_LENGTH } from "@/lib/posts/types";

interface PostEditorProps {
  id: string;
  label: string;
  /** Shown above the box; otherwise the label is for screen readers only. */
  showLabel?: boolean;
  initialBody?: string;
  hint?: string;
  submitLabel: string;
  /** Resolves to an error message, or null when the post was saved. */
  onSubmit: (body: string) => Promise<string | null>;
  onCancel?: () => void;
  clearOnSuccess?: boolean;
}

/** Text box with a live character count, shared by the composer and post editing. */
export default function PostEditor({
  id,
  label,
  showLabel = false,
  initialBody = "",
  hint,
  submitLabel,
  onSubmit,
  onCancel,
  clearOnSuccess = false,
}: PostEditorProps) {
  const [body, setBody] = useState(initialBody);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const length = postLength(normalizePostBody(body));
  const tooLong = length > MAX_POST_LENGTH;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const validation = validatePostBody(body);

    if (!validation.ok) {
      setError(validation.error);
      return;
    }

    setBusy(true);
    setError(null);

    const failure = await onSubmit(validation.body);

    setBusy(false);

    if (failure) {
      setError(failure);
    } else if (clearOnSuccess) {
      setBody("");
    }
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <label htmlFor={id} className={showLabel ? "block text-sm font-medium" : "sr-only"}>
        {label}
      </label>
      <textarea
        id={id}
        rows={3}
        value={body}
        onChange={(event) => setBody(event.target.value)}
        aria-describedby={`${id}-count${hint ? ` ${id}-hint` : ""}`}
        aria-invalid={tooLong}
        className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-transparent"
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          {hint && <span id={`${id}-hint`}>{hint} </span>}
          <span id={`${id}-count`} className={tooLong ? "text-red-600" : undefined}>
            {length.toLocaleString("en-US")} / {MAX_POST_LENGTH.toLocaleString("en-US")}
          </span>
        </p>

        <div className="flex gap-2">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium disabled:opacity-60 dark:border-zinc-700"
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            disabled={busy || length === 0 || tooLong}
            className="rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900"
          >
            {busy ? "Saving…" : submitLabel}
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </form>
  );
}
