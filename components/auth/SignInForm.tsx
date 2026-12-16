"use client";

import { useState, type FormEvent } from "react";

import { getBrowserClient } from "@/lib/supabase/browser";

interface SignInFormProps {
  /** Same-site path to return to after sign-in (already validated). */
  next: string;
}

type Status =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "sent"; email: string }
  | { kind: "error"; message: string };

function callbackUrl(next: string): string {
  const url = new URL("/auth/callback", window.location.origin);
  url.searchParams.set("next", next);
  return url.toString();
}

/**
 * Magic-link and Google sign-in. Functional and lightly styled on purpose;
 * visual design is done separately.
 */
export default function SignInForm({ next }: SignInFormProps) {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  async function sendLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const supabase = getBrowserClient();
    const address = email.trim();

    if (!supabase || !address) {
      return;
    }

    setStatus({ kind: "sending" });

    const { error } = await supabase.auth.signInWithOtp({
      email: address,
      options: { emailRedirectTo: callbackUrl(next) },
    });

    setStatus(
      error
        ? { kind: "error", message: "Couldn't send the link. Try again in a minute." }
        : { kind: "sent", email: address }
    );
  }

  async function signInWithGoogle() {
    const supabase = getBrowserClient();

    if (!supabase) {
      return;
    }

    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: callbackUrl(next) },
    });

    if (error) {
      setStatus({ kind: "error", message: "Google sign-in isn't available right now." });
    }
  }

  if (status.kind === "sent") {
    return (
      <p role="status" className="mt-6 text-sm">
        Check {status.email} for a sign-in link. You can close this tab.
      </p>
    );
  }

  return (
    <div className="mt-6 space-y-6">
      <button
        type="button"
        onClick={signInWithGoogle}
        className="w-full rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium dark:border-zinc-700"
      >
        Continue with Google
      </button>

      <form onSubmit={sendLink} className="space-y-3">
        <label htmlFor="sign-in-email" className="block text-sm font-medium">
          Email
        </label>
        <input
          id="sign-in-email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-transparent"
        />
        <button
          type="submit"
          disabled={status.kind === "sending"}
          className="w-full rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900"
        >
          {status.kind === "sending" ? "Sending…" : "Email me a sign-in link"}
        </button>
      </form>

      {status.kind === "error" && (
        <p role="alert" className="text-sm text-red-600">
          {status.message}
        </p>
      )}
    </div>
  );
}
