import assert from "node:assert/strict";
import { test } from "node:test";

import { z } from "zod";

import { toGeminiJsonSchema } from "./gemini";

test("rewrites nullable type arrays as anyOf and drops $schema", () => {
  const schema = toGeminiJsonSchema(
    z.object({
      amount: z.number().nullable(),
      direction: z.enum(["positive", "negative"]),
      points: z.array(z.object({ text: z.string() })),
    })
  );

  assert.equal(schema.$schema, undefined);
  assert.deepEqual(schema, {
    type: "object",
    properties: {
      amount: { anyOf: [{ type: "number" }, { type: "null" }] },
      direction: { type: "string", enum: ["positive", "negative"] },
      points: {
        type: "array",
        items: {
          type: "object",
          properties: { text: { type: "string" } },
          required: ["text"],
          additionalProperties: false,
        },
      },
    },
    required: ["amount", "direction", "points"],
    additionalProperties: false,
  });
});
