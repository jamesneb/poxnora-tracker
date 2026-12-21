import { test } from "node:test";
import assert from "node:assert/strict";
import { computeOverview } from "../src/server/overview.ts";
import type { Reading } from "../src/server/leaderboard.ts";
import { matchKey, type Leader, type Match, type PlayerRecord } from "../src/domain.ts";

const match = (playedAt: string, winner: string, loser: string, map = "Underdepths"): Match => {
  const m = { playedAt, winners: [winner], losers: [loser], type: "1v1", ranked: true, map, ratingChange: 5, durationMinutes: 10 };
  return { key: matchKey(m), ...m };
};
const player = (name: string, matches: Match[]): PlayerRecord => ({
  name, accountId: 1, state: "ready", matches, complete: true, syncedAt: null, requestedAt: null, rating: null, rank: null, league: null,
});
const row = (name: string, rating: number | null, wins: number, losses: number) => ({ name, rating, wins, losses });
const readings: Reading[] = [
  { at: "2026-12-01T10:00:00.000Z", changes: [row("A", 500, 100, 50), row("B", 400, 10, 90), row("C", null, 0, 0)] },
  { at: "2026-12-02T10:00:00.000Z", changes: [row("A", 510, 101, 50), row("B", 392, 10, 91)] },
  { at: "2026-12-13T10:00:00.000Z", changes: [row("A", 530, 103, 50), row("B", 380, 10, 93), row("New", 300, 700, 600)] },
];
const leaders: Leader[] = [{ rank: 1, ...row("A", 530, 103, 50) }, { rank: 2, ...row("B", 380, 10, 93) }, { rank: 3, ...row("New", 300, 700, 600) }, { rank: 4, ...row("C", null, 0, 0) }];
const latest = { at: "2026-12-13T10:00:00.000Z", leaders };
const now = new Date("2026-12-14T12:00:00Z");

test("changes between readings give matches, active players and each player's games and rating change", () => {
  const o = computeOverview({ latest, readings, records: [] }, "all", now);
  assert.deepEqual(o.totals, { players: 4, active: 2, matches: 3 });
  assert.deepEqual(o.players.map((p) => [p.rank, p.name, p.games, p.ratingDelta]), [[1, "A", 3, 30], [2, "B", 3, -20], [3, "New", 0, 0], [4, "C", 0, 0]]);
  assert.deepEqual([o.activity[0], o.activity[1], o.activity.at(-2)], [
    { start: "2026-12-01", matches: 0 }, { start: "2026-12-02", matches: 1 }, { start: "2026-12-13", matches: 2 },
  ]);
});

test("a range counts only its own readings, measured from the reading before it", () => {
  const o = computeOverview({ latest, readings, records: [] }, "7", now);
  assert.equal(o.totals.matches, 2);
  assert.deepEqual([o.players[0].games, o.players[0].ratingDelta], [2, 20]);
  assert.equal(o.activity[0].start, "2026-12-07");
});

test("maps come from looked-up players, counting a match both of them played once", () => {
  const ab = match("2026-12-14T06:00:00", "A", "B");
  const ac = match("2026-12-13T06:00:00", "A", "C", "Kthir Forest");
  const old = match("2026-10-01T06:00:00", "A", "B", "Ancient Map");
  const o = computeOverview({ latest, readings, records: [player("A", [ab, ac, old]), player("B", [ab, old]), player("waiting", [])] }, "30", now);
  assert.deepEqual(o.maps, { from: ["A", "B"], matches: 2, top: [{ map: "Underdepths", matches: 1 }, { map: "Kthir Forest", matches: 1 }] });
});

test("before the first reading everything is empty rather than broken", () => {
  const o = computeOverview({ latest: null, readings: [], records: [] }, "all", now);
  assert.deepEqual([o.readAt, o.trackedSince, o.totals, o.players], [null, null, { players: 0, active: 0, matches: 0 }, []]);
});
