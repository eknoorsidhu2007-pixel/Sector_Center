import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { normalizePostBody, postLength, tokenizePost, validatePostBody, type PostSegment } from "./text";

function cashtags(segments: PostSegment[]): string[] {
  return segments.flatMap((segment) => (segment.kind === "cashtag" ? [segment.ticker] : []));
}

function links(segments: PostSegment[]): string[] {
  return segments.flatMap((segment) => (segment.kind === "link" ? [segment.text] : []));
}

describe("tokenizePost", () => {
  it("recognizes the same cashtags as the database trigger", () => {
    // Same body as the cashtag case in supabase/tests/user-posts.test.ts.
    const body = "Long $aapl and $BRK.B, not $5 or x$MSFT. $AAPL again; $TSLA's day";
    const segments = tokenizePost(body, ["AAPL", "BRK.B", "TSLA", "MSFT"]);

    assert.deepEqual(cashtags(segments), ["AAPL", "BRK.B", "AAPL", "TSLA"]);
    assert.equal(segments.find((segment) => segment.kind === "cashtag")?.text, "$aapl");
  });

  it("links only cashtags the database attached to the post", () => {
    const segments = tokenizePost("$AAPL and $ZZZZ", ["AAPL"]);

    assert.deepEqual(segments, [
      { kind: "cashtag", text: "$AAPL", ticker: "AAPL" },
      { kind: "text", text: " and $ZZZZ" },
    ]);
  });

  it("keeps the original text when segments are joined back together", () => {
    const body = "See https://example.com/a?b=1, then $NVDA (https://en.wikipedia.org/wiki/Nvidia_(company)).";
    const joined = tokenizePost(body, ["NVDA"])
      .map((segment) => segment.text)
      .join("");

    assert.equal(joined, body);
  });

  it("trims sentence punctuation and unmatched parentheses from links", () => {
    const segments = tokenizePost(
      "Filing: https://sec.gov/x. Wiki (https://en.wikipedia.org/wiki/Nvidia_(company)) ok",
      []
    );

    assert.deepEqual(links(segments), [
      "https://sec.gov/x",
      "https://en.wikipedia.org/wiki/Nvidia_(company)",
    ]);
  });

  it("keeps a dollar sign inside a link as part of the link", () => {
    const segments = tokenizePost("https://example.com/$AAPL", ["AAPL"]);

    assert.deepEqual(links(segments), ["https://example.com/$AAPL"]);
    assert.deepEqual(cashtags(segments), []);
  });

  it("only links http and https URLs that parse", () => {
    const segments = tokenizePost("javascript:alert(1) https:// ftp://x.com www.example.com", []);

    assert.deepEqual(links(segments), []);
    assert.equal(segments.length, 1);
  });
});

describe("validatePostBody", () => {
  it("normalizes line endings, control characters and runs of blank lines", () => {
    assert.equal(normalizePostBody("  a\r\nb\u0007\n\n\n\nc\t "), "a\nb\n\nc");
  });

  it("counts characters the way Postgres does", () => {
    assert.equal(postLength("📈📉"), 2);
    assert.deepEqual(validatePostBody("📈".repeat(1000)), { ok: true, body: "📈".repeat(1000) });
    assert.equal(validatePostBody("a".repeat(1001)).ok, false);
  });

  it("rejects empty, blank and non-string bodies", () => {
    for (const raw of ["", "   \n\t", undefined, 42, null]) {
      assert.equal(validatePostBody(raw).ok, false, JSON.stringify(raw));
    }
  });
});
