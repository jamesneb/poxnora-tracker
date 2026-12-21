import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { factionStats, guessFactions, playedIn, type Book } from "../src/server/decks.ts";
import { openDecks } from "../src/server/deck-store.ts";
import { MatchSchema, type LoggedGame, type Match, type SeenMatch } from "../src/domain.ts";

const game = (deck: string, from: string, to: string): LoggedGame => ({ deck, startedAt: `2026-12-15T${from}Z`, endedAt: `2026-12-15T${to}Z` });
const ended = (at: string, winner = "Me"): Match =>
  ({ key: at, playedAt: `2026-12-15T${at}`, winners: [winner], losers: [winner === "Me" ? "B" : "Me"], type: "1v1", ranked: true, map: "M", ratingChange: 1, durationMinutes: 5 });
const games = [game("KF Archers", "06:00:00", "06:10:00"), game("UD/FS mix", "06:10:14", "06:30:00")];

const book = (factions: Book["factions"] = {}): Book => ({ games, factions });
const seen = (from: string, to: string, winner: SeenMatch["winners"][0], loser: SeenMatch["losers"][0]): SeenMatch =>
  ({ startedAt: `2026-12-15T${from}.000Z`, endedAt: `2026-12-15T${to}.000Z`, winners: [winner], losers: [loser] });

test("a match gets the deck of the game running when it ended, with slack only outside every game", () => {
  const found = playedIn([ended("06:09:58"), ended("06:10:20"), ended("06:31:00"), ended("06:40:00"), ended("05:00:00")], "Me", book(), []);
  assert.deepEqual([...found].map(([k, p]) => [k, p.deck]), [["06:09:58", "KF Archers"], ["06:10:20", "UD/FS mix"], ["06:31:00", "UD/FS mix"]]);
});

test("a match read from the game gives both sides' factions, from either player's point of view", () => {
  const read = [seen("06:00:00", "06:10:00", { name: "ME", factions: ["Savage Tundra"], runes: [] }, { name: "B", factions: ["Forglar Swamp", "Underdepths"], runes: [] })];
  const ms = [ended("06:09:50")];
  const mine = factionStats(ms, "me", book(), playedIn(ms, "me", book(), read)).stats;
  assert.deepEqual(mine.played, [{ label: "Savage Tundra", games: 1, wins: 1 }]);
  assert.deepEqual(mine.matchups.map((r) => [r.mine, r.theirs]), [["Savage Tundra", "Forglar Swamp"], ["Savage Tundra", "Underdepths"]]);
  assert.deepEqual(mine.decks[0], { deck: "KF Archers", factions: ["Savage Tundra"], source: "game", runes: [], games: 1, wins: 1 });
  const none: Book = { games: [], factions: {} };
  const theirs = factionStats(ms, "B", none, playedIn(ms, "B", none, read)).stats;
  assert.deepEqual([theirs.played.length, theirs.faced], [2, [{ label: "Savage Tundra", games: 1, wins: 0 }]]);
});

test("a match read from the game is not given to another opponent, or to the other result", () => {
  const read = [seen("06:00:00", "06:10:00", { name: "Me", factions: ["Savage Tundra"], runes: [] }, { name: "C", factions: [], runes: [] }), seen("06:00:00", "06:10:00", { name: "B", factions: [], runes: [] }, { name: "Me", factions: [], runes: [] })];
  assert.equal(playedIn([ended("06:09:50")], "Me", { games: [], factions: {} }, read).size, 0);
});

test("initials in a deck's name are read as factions, capitals only and never more than two", () => {
  assert.deepEqual(guessFactions("KF Archers"), ["K'thir Forest"]);
  assert.deepEqual(guessFactions("UD/FS mix"), ["Underdepths", "Forglar Swamp"]);
  assert.deepEqual(guessFactions("this is fun"), []);
  assert.equal(guessFactions("KF FS UD").length, 2);
});

test("a split deck counts for both factions, and a faction set by hand replaces the guess", () => {
  const ms = [ended("06:09:00"), ended("06:20:00", "B")];
  const set = book({ "KF Archers": ["Underdepths"] });
  const { stats } = factionStats(ms, "me", set, playedIn(ms, "me", set, []));
  assert.deepEqual(stats.played, [{ label: "Underdepths", games: 2, wins: 1 }, { label: "Forglar Swamp", games: 1, wins: 0 }]);
  assert.deepEqual(stats.decks.map((d) => [d.deck, d.source]), [["KF Archers", "set"], ["UD/FS mix", "guess"]]);
  assert.deepEqual(stats.faced, []);
});

test("logged games add up across game launches and restarts, and only logged decks can be labelled", async () => {
  const dir = join(await mkdtemp(join(tmpdir(), "pox-decks-")), "decks");
  const store = (await openDecks(dir))._unsafeUnwrap();
  await store.record({ player: "Me", games: [games[0]] });
  await store.record({ player: "me", games });
  await store.record({ player: "me", games: [games[1]] });
  assert.ok((await store.label("ME", { deck: "KF Archers", factions: ["Underdepths"] })).isOk());
  assert.ok((await store.label("me", { deck: "Nope", factions: [] })).isErr());
  const again = (await openDecks(dir))._unsafeUnwrap().get("me");
  assert.deepEqual([again.games, again.factions], [games, { "KF Archers": ["Underdepths"] }]);
});

test("a match length of decades is read as not recorded", () => {
  assert.equal(MatchSchema.parse({ ...ended("06:00:00"), durationMinutes: 29_099_641 }).durationMinutes, null);
});
