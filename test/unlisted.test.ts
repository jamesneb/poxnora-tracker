import { test } from "node:test";
import assert from "node:assert/strict";
import { playerPage } from "../src/server/player-page.ts";
import type { Match, PlayerRecord, SeenMatch } from "../src/domain.ts";

const listed = (at: string, map = "Underdepths"): Match =>
  ({ key: at, playedAt: at, winners: ["Them"], losers: ["Me"], type: "1v1", ranked: true, map, ratingChange: -8, durationMinutes: 22 });
const record = (matches: Match[]): PlayerRecord =>
  ({ name: "Me", accountId: 1, state: "ready", matches, complete: true, syncedAt: null, requestedAt: null, rating: 500, rank: 1, league: null });
const seen: SeenMatch[] = [{
  startedAt: "2026-12-16T05:45:13.076Z", endedAt: "2026-12-16T06:07:41.438Z",
  winners: [{ name: "Them", factions: ["Shattered Peaks"], runes: [] }], losers: [{ name: "Me", factions: ["K'thir Forest"], runes: [] }],
}];
const game = (from: string, to: string) => ({ deck: "KF Archers", startedAt: `${from}.000Z`, endedAt: `${to}.000Z` });
const book = { factions: {}, games: [game("2026-12-13T01:00:00", "2026-12-13T01:20:00"), game("2026-12-15T01:00:00", "2026-12-15T01:20:00"), game("2026-12-16T05:45:13", "2026-12-16T06:07:45")] };
const now = new Date("2026-12-16T16:00:00Z");
const page = (matches: Match[]) => playerPage({ record: record(matches), book, seen, latest: null }, "all", now);

test("a match recorded from the game shows before the site has listed it, with nothing made up", () => {
  const { matches, stats, player } = page([listed("2026-12-14T07:49:09")]);
  const [first] = matches;
  assert.deepEqual([first.unlisted, first.winners, first.mine, first.theirs, first.deck], [true, ["Them"], ["K'thir Forest"], ["Shattered Peaks"], "KF Archers"]);
  assert.deepEqual([first.map, first.ratingChange, first.durationMinutes], ["", null, 22]);
  assert.deepEqual(stats.factions.matchups, [{ mine: "K'thir Forest", theirs: "Shattered Peaks", games: 1, wins: 0 }]);
  assert.deepEqual([stats.games, player.matchesTotal, stats.maps.length, stats.rating.length], [2, 1, 1, 1]);
  assert.equal(stats.waiting, 1);
});

test("once the site lists it, the site's row replaces it and the factions stay", () => {
  const { matches, stats } = page([listed("2026-12-16T06:07:39"), listed("2026-12-14T07:49:09")]);
  assert.deepEqual([matches.length, matches[0].unlisted, matches[0].ratingChange, matches[0].theirs], [2, undefined, -8, ["Shattered Peaks"]]);
  assert.equal(stats.waiting, 0);
});

test("runes count once per match however many copies, for and against, and a deck shows its latest list", () => {
  const rune = (id: number) => ({ kind: "champion" as const, id, name: `Rune ${id}` });
  const withRunes: SeenMatch[] = [{ ...seen[0], winners: [{ ...seen[0].winners[0], runes: [rune(1), rune(1)] }], losers: [{ ...seen[0].losers[0], runes: [rune(2), rune(3)] }] }];
  const { stats } = playerPage({ record: record([]), book, seen: withRunes, latest: null }, "all", now);
  assert.deepEqual(stats.factions.runes.theirs, [{ kind: "champion", name: "Rune 1", games: 1, wins: 0 }]);
  assert.deepEqual(stats.factions.runes.mine.map((r) => r.name), ["Rune 2", "Rune 3"]);
  assert.deepEqual(stats.factions.decks[0].runes, [rune(2), rune(3)]);
});
