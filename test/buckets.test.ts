import { test } from "node:test";
import assert from "node:assert/strict";
import { bucketFor, bucketStart, series } from "../src/server/buckets.ts";

test("a series has one point per bucket with no gaps", () => {
  const counts = [{ day: "2026-12-10", n: 1 }, { day: "2026-12-12", n: 1 }, { day: "2026-12-12", n: 4 }];
  assert.deepEqual(series(counts, "2026-12-10", "2026-12-12", "day"), [
    { start: "2026-12-10", matches: 1 }, { start: "2026-12-11", matches: 0 }, { start: "2026-12-12", matches: 5 },
  ]);
});

test("weeks start on Monday and months on the first", () => {
  assert.equal(bucketStart("2026-12-13", "week"), "2026-12-07");
  assert.equal(bucketStart("2026-12-14", "week"), "2026-12-14");
  assert.equal(bucketStart("2026-12-14", "month"), "2026-12-01");
});

test("longer spans use coarser buckets", () => {
  assert.equal(bucketFor("2026-11-14", "2026-12-14"), "day");
  assert.equal(bucketFor("2025-12-14", "2026-12-14"), "week");
  assert.equal(bucketFor("2020-05-18", "2026-12-14"), "month");
});
