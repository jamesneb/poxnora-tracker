import { test } from "node:test";
import assert from "node:assert/strict";
import { habits } from "../src/server/habits.ts";
import type { Match } from "../src/domain.ts";

const match = (at: string, won: boolean, minutes: number | null = 10, opponent = "B"): Match =>
  ({ key: at, playedAt: at, winners: [won ? "Me" : opponent], losers: [won ? opponent : "Me"], type: "1v1", ranked: true, map: "M", ratingChange: 1, durationMinutes: minutes });
const newestFirst = [
  match("2026-12-14T05:00:00", false, 50, "Strong"),
  match("2026-12-14T03:30:00", true, 25, "Weak"),
  match("2026-12-14T03:00:00", true, null, "Even"),
  match("2026-12-14T02:40:00", false, 1),
  match("2025-01-01T00:00:00", true, 10),
];
const ratings = new Map([["me", 500], ["strong", 600], ["weak", 400], ["even", 520]]);

test("each game is compared with the one before it, unless there was a long break", () => {
  const h = habits(newestFirst, "me", null, ratings);
  assert.deepEqual(h.momentum, [
    { label: "After a win", games: 1, wins: 1 }, { label: "After a loss", games: 1, wins: 1 }, { label: "First of a sitting", games: 3, wins: 1 },
  ]);
});

test("the range limits what is counted but not what a game is compared with", () => {
  const h = habits(newestFirst, "Me", "2026-12-14T02:50:00", ratings);
  assert.deepEqual(h.momentum[1], { label: "After a loss", games: 1, wins: 1 });
  assert.deepEqual(h.years, [{ label: "2026", games: 3, wins: 2 }]);
});

test("lengths, opponents' ratings and streaks", () => {
  const h = habits(newestFirst, "Me", null, ratings);
  assert.deepEqual(h.lengths.map((r) => [r.label, r.games]), [["Under 2 min", 1], ["10–19 min", 1], ["20–29 min", 1], ["45 min or more", 1]]);
  assert.deepEqual(h.strength.map((r) => [r.label, r.wins, r.games]), [["100+ above", 0, 1], ["Within 100", 1, 1], ["100+ below", 1, 1]]);
  assert.deepEqual(h.streaks, { win: 2, loss: 1, current: { won: false, length: 1 } });
  assert.deepEqual(habits([], "Me", null, ratings).streaks, { win: 0, loss: 0, current: null });
});
