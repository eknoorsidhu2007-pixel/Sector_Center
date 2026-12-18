import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  decodeCursor,
  encodeCursor,
  FIRST_PAGE,
  FIRST_PROFILE_PAGE,
  type FeedCursor,
} from "./cursor";

const AT = "2026-12-16T12:00:00+00:00";
const COURT_ID = "courtlistener:1:24-cv-01234 (D. Del.), In re Acme Corp., No. 2";
const POST_ID = "0f8c2d4e-5b6a-4c3d-9e8f-1a2b3c4d5e6f";

function atEvent(id: string): FeedCursor {
  return {
    events: { at: AT, key: id },
    overviews: { at: AT, key: "0000320193" },
    posts: { at: "2026-12-16T12:00:00.123456+00:00", key: POST_ID },
  };
}

function rawCursor(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function encodedId(id: string): string {
  return Buffer.from(id).toString("base64url");
}

const BASE64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** Same bytes when decoded, but with an unused trailing bit set. */
function nonCanonical(encoded: string): string {
  const last = BASE64URL.indexOf(encoded.at(-1) ?? "");
  return encoded.slice(0, -1) + BASE64URL[last ^ 1];
}

describe("feed cursor", () => {
  it("round-trips a court-style event id with spaces, commas, parentheses, dots and colons", () => {
    const cursor = atEvent(COURT_ID);
    const encoded = encodeCursor(cursor);

    assert.ok(encoded);
    assert.deepEqual(decodeCursor(encoded), cursor);
  });

  it("round-trips ids from other sources", () => {
    for (const id of [
      "sec-8k:0000050863-25-000123",
      "usaspending:CONT_AWD_W91CRB21C0001_9700_-NONE-_-NONE-",
      "courtlistener:Société Générale v. Doe",
      `x:${"a".repeat(254)}`,
    ]) {
      assert.deepEqual(decodeCursor(encodeCursor(atEvent(id)) ?? ""), atEvent(id), id);
    }
  });

  it("carries the event id base64url-encoded inside the cursor", () => {
    const inner = JSON.parse(
      Buffer.from(encodeCursor(atEvent(COURT_ID)) ?? "", "base64url").toString("utf8")
    );

    assert.equal(inner.events.key, encodedId(COURT_ID));
    assert.match(inner.events.key, /^[A-Za-z0-9_-]+$/);
  });

  it("round-trips start and end positions, and ends when every source is done", () => {
    assert.deepEqual(decodeCursor(encodeCursor(FIRST_PAGE) ?? ""), FIRST_PAGE);
    assert.deepEqual(decodeCursor(encodeCursor(FIRST_PROFILE_PAGE) ?? ""), FIRST_PROFILE_PAGE);
    assert.deepEqual(
      decodeCursor(encodeCursor({ events: "end", overviews: "start", posts: "end" }) ?? ""),
      { events: "end", overviews: "start", posts: "end" }
    );
    assert.equal(encodeCursor({ events: "end", overviews: "end", posts: "end" }), null);
  });

  it("round-trips a post position on its own", () => {
    const cursor: FeedCursor = {
      events: "end",
      overviews: "end",
      posts: { at: AT, key: POST_ID },
    };

    assert.deepEqual(decodeCursor(encodeCursor(cursor) ?? ""), cursor);
  });

  it("rejects ids that could break out of the quoted filter value", () => {
    for (const id of ['contract:abc",id.gt.(', "contract:abc\\", "contract:line\nbreak"]) {
      const cursor = rawCursor({
        events: { at: AT, key: encodedId(id) },
        overviews: "end",
        posts: "end",
      });
      assert.equal(decodeCursor(cursor), null, JSON.stringify(id));
    }
  });

  it("rejects malformed or tampered cursors", () => {
    const event = (key: string, at = AT) => ({ events: { at, key }, overviews: "end", posts: "end" });
    const post = (key: string) => ({ events: "end", overviews: "end", posts: { at: AT, key } });

    const bad = [
      "not base64!",
      "A".repeat(1025),
      rawCursor({ events: "start" }),
      rawCursor({ events: "end", overviews: "end" }),
      rawCursor({ events: "end", overviews: "end", posts: "end", extra: 1 }),
      rawCursor(event(COURT_ID)),
      rawCursor(event(encodedId("Upper:case-source"))),
      rawCursor(event(encodedId("no-colon"))),
      rawCursor(event(encodedId(`x:${"a".repeat(255)}`))),
      rawCursor(event(`${encodedId("sec-8k:1")}=`)),
      rawCursor(event(nonCanonical(encodedId("sec-8k:1")))),
      rawCursor(event(encodedId("sec-8k:1"), "yesterday")),
      rawCursor({ events: "end", overviews: { at: AT, key: "123" }, posts: "end" }),
      rawCursor(post(POST_ID.toUpperCase())),
      rawCursor(post(`${POST_ID}",id.gt.(`)),
      rawCursor(post("not-a-uuid")),
    ];

    for (const raw of bad) {
      assert.equal(decodeCursor(raw), null, raw.slice(0, 40));
    }
  });
});
