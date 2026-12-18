import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PostingNotAllowedError, PostRateLimitError, postWriteError } from "./index";

describe("postWriteError", () => {
  it("maps the trigger's custom SQLSTATEs to typed errors", () => {
    assert.ok(postWriteError("x", { code: "SC429", message: "" }) instanceof PostRateLimitError);
    assert.ok(postWriteError("x", { code: "SC403", message: "" }) instanceof PostingNotAllowedError);
  });

  it("keeps other database errors generic and labelled", () => {
    const error = postWriteError("Failed to create post", { code: "23514", message: "check failed" });

    assert.equal(error.constructor, Error);
    assert.equal(error.message, "Failed to create post: check failed");
  });
});
