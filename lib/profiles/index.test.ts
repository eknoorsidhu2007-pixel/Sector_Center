import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { normalizeHandle, parseBirthYear, postingStateFrom } from "./index";

const NOW = new Date("2026-12-17T12:00:00Z");

describe("normalizeHandle", () => {
  it("accepts an optional @ and any case", () => {
    assert.equal(normalizeHandle("@Value_Investor"), "value_investor");
    assert.equal(normalizeHandle("  abc  "), "abc");
  });

  it("rejects handles the database would refuse", () => {
    for (const input of ["ab", "a".repeat(21), "has space", "dash-ed", "émile", "@@double", "", null, undefined]) {
      assert.equal(normalizeHandle(input), null, String(input));
    }
  });
});

describe("parseBirthYear", () => {
  it("accepts four-digit years as numbers or strings", () => {
    assert.equal(parseBirthYear(1990, NOW), 1990);
    assert.equal(parseBirthYear(" 2010 ", NOW), 2010);
    assert.equal(parseBirthYear(2026, NOW), 2026);
    assert.equal(parseBirthYear(1906, NOW), 1906);
  });

  it("rejects future, implausibly old and malformed years", () => {
    for (const value of [2027, 1905, 1990.5, "19x0", "90", "", null, undefined, Number.NaN]) {
      assert.equal(parseBirthYear(value, NOW), null, String(value));
    }
  });
});

describe("postingStateFrom", () => {
  const active = (handle: string | null) => ({ handle, status: "active" as const });

  it("is ready once the age gate is passed and a handle is set", () => {
    assert.deepEqual(postingStateFrom(active("trader"), { passed: true }), {
      kind: "ready",
      handle: "trader",
    });
  });

  it("asks for a birth year first, then a handle", () => {
    assert.deepEqual(postingStateFrom(active(null), null), {
      kind: "needs-setup",
      handle: null,
      needsBirthYear: true,
    });
    assert.deepEqual(postingStateFrom(active("legacy"), null), {
      kind: "needs-setup",
      handle: "legacy",
      needsBirthYear: true,
    });
    assert.deepEqual(postingStateFrom(active(null), { passed: true }), {
      kind: "needs-setup",
      handle: null,
      needsBirthYear: false,
    });
  });

  it("refuses under-13s even if a handle exists, and suspends muted or banned users", () => {
    assert.deepEqual(postingStateFrom(active("kid"), { passed: false }), { kind: "refused" });
    assert.deepEqual(postingStateFrom({ handle: "x", status: "muted" }, { passed: true }), {
      kind: "suspended",
    });
    assert.deepEqual(postingStateFrom({ handle: "x", status: "banned" }, { passed: true }), {
      kind: "suspended",
    });
  });
});
