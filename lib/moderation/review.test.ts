import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { groupReports, isAdminUser, isReviewDecision, type ReportRow } from "./review";

const ADMIN = "0f8c2d4e-5b6a-4c3d-9e8f-1a2b3c4d5e6f";
const OTHER = "11111111-2222-4333-8444-555555555555";

function report(
  postId: string,
  reason: ReportRow["reason"],
  hour: number,
  status: "visible" | "hidden" = "visible"
): ReportRow {
  return {
    post_id: postId,
    reason,
    created_at: `2026-12-17T${String(hour).padStart(2, "0")}:00:00+00:00`,
    post: {
      body: `body of ${postId}`,
      status,
      created_at: "2026-12-17T00:00:00+00:00",
      author: { handle: `author_${postId}` },
    },
  };
}

describe("isAdminUser", () => {
  it("matches ids from a comma-separated list, ignoring case and spaces", () => {
    assert.equal(isAdminUser(ADMIN, ` ${OTHER} , ${ADMIN.toUpperCase()} `), true);
    assert.equal(isAdminUser(OTHER, ADMIN), false);
  });

  it("denies everyone when unset or malformed", () => {
    assert.equal(isAdminUser(ADMIN, undefined), false);
    assert.equal(isAdminUser(ADMIN, ""), false);
    assert.equal(isAdminUser("*", "*"), false);
  });
});

describe("isReviewDecision", () => {
  it("accepts only keep and remove", () => {
    assert.equal(isReviewDecision("keep"), true);
    assert.equal(isReviewDecision("remove"), true);
    assert.equal(isReviewDecision("ban"), false);
    assert.equal(isReviewDecision(undefined), false);
  });
});

describe("groupReports", () => {
  it("groups by post with reason counts and the latest report time", () => {
    const [post] = groupReports([report("a", "spam", 9), report("a", "scam", 11), report("a", "spam", 10)]);

    assert.equal(post.postId, "a");
    assert.equal(post.authorHandle, "author_a");
    assert.equal(post.openReports, 3);
    assert.equal(post.latestReportAt, "2026-12-17T11:00:00+00:00");
    assert.deepEqual(
      post.reasons.map(({ reason, count }) => [reason, count]),
      [
        ["spam", 2],
        ["scam", 1],
      ]
    );
  });

  it("puts hidden posts first, then the most reported, then the most recent", () => {
    const order = groupReports([
      report("recent", "spam", 12),
      report("busy", "spam", 8),
      report("busy", "abuse", 9),
      report("older", "other", 7),
      report("hidden", "spam", 1, "hidden"),
    ]).map((post) => post.postId);

    assert.deepEqual(order, ["hidden", "busy", "recent", "older"]);
  });

  it("skips reports whose post is gone", () => {
    assert.deepEqual(groupReports([{ ...report("a", "spam", 1), post: null }]), []);
  });
});
