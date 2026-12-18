/**
 * Post text: normalizing and validating what users write, and splitting a
 * stored body into plain text, links and cashtags for display.
 *
 * Posts are plain text. Nothing here produces HTML; components render the
 * segments as React text nodes and elements.
 */

import { MAX_POST_LENGTH } from "./types";

/** Keep in step with private.post_cashtags() in the user-posts migration. */
const CASHTAG = String.raw`(?<![A-Za-z0-9_$])\$([A-Za-z]{1,5}(?:[.-][A-Za-z]{1,2})?)(?![A-Za-z0-9])`;
const URL_CANDIDATE = String.raw`https?:\/\/[^\s<>"]+`;

/** Group 1 is a link, group 2 a cashtag. Links come first so a "$" inside a URL stays part of it. */
const TOKEN = new RegExp(`(${URL_CANDIDATE})|${CASHTAG}`, "gi");

const TRAILING_PUNCTUATION = /[.,;:!?'"*]$/;
const CONTROL_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export type PostSegment =
  | { kind: "text"; text: string }
  | { kind: "link"; text: string; href: string }
  | { kind: "cashtag"; text: string; ticker: string };

export type PostBodyValidation = { ok: true; body: string } | { ok: false; error: string };

/** Length in characters as Postgres counts them, so an emoji is one, not two. */
export function postLength(body: string): number {
  return Array.from(body).length;
}

export function normalizePostBody(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(CONTROL_CHARACTERS, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function validatePostBody(raw: unknown): PostBodyValidation {
  if (typeof raw !== "string") {
    return { ok: false, error: "Write something to post" };
  }

  const body = normalizePostBody(raw);

  if (body.length === 0) {
    return { ok: false, error: "Write something to post" };
  }

  if (postLength(body) > MAX_POST_LENGTH) {
    return {
      ok: false,
      error: `Posts can be up to ${MAX_POST_LENGTH.toLocaleString("en-US")} characters`,
    };
  }

  return { ok: true, body };
}

function count(text: string, character: string): number {
  return text.split(character).length - 1;
}

/** Drops sentence punctuation and an unmatched ")" that followed a pasted link. */
function trimUrl(raw: string): string {
  let url = raw;

  while (url.length > 0) {
    if (TRAILING_PUNCTUATION.test(url)) {
      url = url.slice(0, -1);
    } else if (url.endsWith(")") && count(url, "(") < count(url, ")")) {
      url = url.slice(0, -1);
    } else {
      break;
    }
  }

  return url;
}

function safeHref(candidate: string): string | null {
  try {
    const url = new URL(candidate);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * Splits a body into segments. Only cashtags the database linked to the post
 * (`tickers`) become cashtag segments; anything else stays plain text.
 */
export function tokenizePost(body: string, tickers: readonly string[]): PostSegment[] {
  const linked = new Set(tickers);
  const segments: PostSegment[] = [];
  let consumed = 0;

  const pushText = (text: string) => {
    if (!text) {
      return;
    }

    const previous = segments.at(-1);

    if (previous?.kind === "text") {
      previous.text += text;
    } else {
      segments.push({ kind: "text", text });
    }
  };

  for (const match of body.matchAll(TOKEN)) {
    const start = match.index;
    pushText(body.slice(consumed, start));

    if (match[1]) {
      const text = trimUrl(match[1]);
      const href = safeHref(text);

      if (href) {
        segments.push({ kind: "link", text, href });
      } else {
        pushText(text);
      }

      consumed = start + text.length;
      continue;
    }

    const ticker = match[2].toUpperCase();

    if (linked.has(ticker)) {
      segments.push({ kind: "cashtag", text: match[0], ticker });
    } else {
      pushText(match[0]);
    }

    consumed = start + match[0].length;
  }

  pushText(body.slice(consumed));

  return segments;
}
