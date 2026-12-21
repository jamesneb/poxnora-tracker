import { test } from "node:test";
import assert from "node:assert/strict";
import { playerStats, ratingCurve } from "../src/server/player-stats.ts";
import { matchKey, type Match, type PlayerRecord } from "../src/domain.ts";

const match = (playedAt: string, winner: string, loser: string, ratingChange: number | null, map = "Underdepths", ranked = true): Match => {
  const m = { playedAt, winners: [winner], losers: [loser], type: "1v1", ranked, map, ratingChange, durationMinutes: 10 };
  return { key: matchKey(m), ...m };
};
const me = (matches: Match[], rating: number | null): PlayerRecord => ({
  name: "Me", accountId: 1, state: "ready", matches, complete: true, syncedAt: null, requestedAt: null, rating, rank: null, league: null,
});
const now = new Date("2026-12-14T12:00:00Z");

test("the rating curve walks back from the current rating through ranked changes, oldest first", () => {
  const ms = [
    match("2026-12-14T03:00:00", "Me", "B", 10),
    match("2026-12-13T03:00:00", "C", "Me", -8),
    match("2026-12-12T03:00:00", "Me", "D", null, "Underdepths", false),
    match("2026-12-11T03:00:00", "Me", "E", 5),
  ];
  assert.deepEqual(ratingCurve(ms, 600), [
    { at: "2026-12-11T03:00:00", rating: 598 },
    { at: "2026-12-13T03:00:00", rating: 590 },
    { at: "2026-12-14T03:00:00", rating: 600 },
  ]);
  assert.deepEqual(ratingCurve(ms, null), []);
});

test("stats count only the chosen range, with maps and opponents ranked by games", () => {
  const ms = [
    match("2026-12-14T03:00:00", "Me", "B", 10),
    match("2026-12-13T03:00:00", "B", "Me", -8, "Kthir Forest"),
    match("2026-12-12T03:00:00", "Me", "C", 4),
    match("2026-10-01T03:00:00", "Me", "Z", 7),
  ];
  const { stats, matches } = playerStats(me(ms, 600), "30", now);
  assert.equal(matches.length, 3);
  assert.deepEqual([stats.games, stats.wins, stats.ratingDelta], [3, 2, 6]);
  assert.deepEqual(stats.maps, [{ map: "Underdepths", games: 2, wins: 2 }, { map: "Kthir Forest", games: 1, wins: 0 }]);
  assert.deepEqual(stats.opponents, [{ name: "B", games: 2, wins: 1 }, { name: "C", games: 1, wins: 1 }]);
  assert.equal(stats.activity.length, 31);
  assert.equal(stats.rating.length, 3);
});

test("over all time the rating curve keeps one point per bucket, the last of each", () => {
  const ms = [match("2026-12-14T03:00:00", "Me", "B", 10), match("2026-12-02T03:00:00", "Me", "B", 10), match("2020-01-05T03:00:00", "Me", "B", 10)];
  const { stats } = playerStats(me(ms, 600), "all", now);
  assert.equal(stats.bucket, "month");
  assert.deepEqual(stats.rating.at(-1), { at: "2026-12-01", rating: 600 });
  assert.equal(stats.rating.length, 2);
});

test("the rating curve leaves out the years when the site recorded every change as 0", () => {
  const ms = [match("2026-12-14T03:00:00", "Me", "B", 10), match("2026-12-13T03:00:00", "Me", "B", 0), match("2016-01-02T03:00:00", "B", "Me", -19), match("2012-05-04T03:00:00", "B", "Me", 0)];
  assert.deepEqual(ratingCurve(ms, 600).map((p) => p.at.slice(0, 4)), ["2016", "2026", "2026"]);
});

test("the rating curve stops where it would have to go below zero", () => {
  const ms = [match("2026-12-14T03:00:00", "Me", "B", 10), match("2026-12-13T03:00:00", "Me", "B", 15), match("2026-12-12T03:00:00", "Me", "B", 5)];
  assert.deepEqual(ratingCurve(ms, 20).map((p) => p.rating), [10, 20]);
});
