import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { advance, countBySource, mergeNewest, type Keyed } from "./merge";

function rows(prefix: string, ...hours: number[]): Keyed[] {
  return hours.map((hour, index) => ({
    at: `2026-12-16T${String(hour).padStart(2, "0")}:00:00+00:00`,
    key: `${prefix}${index}`,
  }));
}

describe("mergeNewest", () => {
  it("interleaves three sources newest first and cuts at the limit", () => {
    const merged = mergeNewest(
      { events: rows("e", 20, 10), overviews: rows("o", 15), posts: rows("p", 22, 12, 5) },
      4
    );

    assert.deepEqual(merged, [
      { source: "posts", index: 0 },
      { source: "events", index: 0 },
      { source: "overviews", index: 0 },
      { source: "posts", index: 1 },
    ]);
    assert.deepEqual(countBySource(merged), { events: 1, overviews: 1, posts: 2 });
  });

  it("keeps database order on ties, and events before overviews before posts", () => {
    const merged = mergeNewest(
      { events: rows("e", 12), overviews: rows("o", 12), posts: rows("p", 12, 12) },
      10
    );

    assert.deepEqual(merged, [
      { source: "events", index: 0 },
      { source: "overviews", index: 0 },
      { source: "posts", index: 0 },
      { source: "posts", index: 1 },
    ]);
  });

  it("handles empty sources", () => {
    assert.deepEqual(mergeNewest({ events: [], overviews: [], posts: [] }, 20), []);
  });
});

describe("advance", () => {
  const fetched = rows("p", 22, 12, 5);

  it("moves past the last row shown", () => {
    assert.deepEqual(advance("start", fetched, 2, 3), fetched[1]);
  });

  it("stays put when none of the source's rows were shown", () => {
    const position = { at: "2026-12-16T23:00:00+00:00", key: "p9" };
    assert.deepEqual(advance(position, fetched, 0, 3), position);
  });

  it("ends a source whose short fetch was fully shown", () => {
    assert.equal(advance("start", fetched, 3, 20), "end");
    assert.equal(advance("start", [], 0, 20), "end");
  });

  it("does not end a full fetch, since more rows may follow", () => {
    assert.deepEqual(advance("start", fetched, 3, 3), fetched[2]);
  });

  it("keeps an ended source ended", () => {
    assert.equal(advance("end", [], 0, 20), "end");
  });
});
