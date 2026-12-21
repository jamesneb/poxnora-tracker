import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFile, mkdtemp, readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { okAsync } from "neverthrow";
import { openLeaderboard, READ_EVERY_MS } from "../src/server/leaderboard.ts";
import { readLeaderboard } from "../src/worker/leaderboard.ts";
import type { Leader } from "../src/domain.ts";

const fresh = () => mkdtemp(join(tmpdir(), "pox-board-"));
const at = (iso: string) => new Date(iso);
const leader = (rank: number, name: string, rating: number | null, wins: number, losses: number): Leader => ({ rank, name, rating, wins, losses });

test("each reading stores only players who changed, and a restart remembers all of it", async () => {
  const dir = await fresh();
  const board = (await openLeaderboard(dir))._unsafeUnwrap();
  await board.record([leader(1, "A", 500, 5, 1), leader(2, "B", 400, 3, 3)], at("2026-12-14T10:00:00Z"));
  const moved = [leader(1, "B", 505, 4, 3), leader(2, "A", 500, 5, 1)];
  assert.deepEqual((await board.record(moved, at("2026-12-14T11:00:00Z")))._unsafeUnwrap().changes.map((c) => c.name), ["B"]);
  const again = (await openLeaderboard(dir))._unsafeUnwrap();
  assert.deepEqual([again.latest()!.leaders, again.readings().length], [moved, 2]);
  assert.deepEqual((await again.record(moved, at("2026-12-14T12:00:00Z")))._unsafeUnwrap().changes, []);
});

test("a reading is due at first, then once an hour", async () => {
  const board = (await openLeaderboard(await fresh()))._unsafeUnwrap();
  const start = at("2026-12-14T10:00:00Z");
  assert.equal(board.due(start), true);
  await board.record([leader(1, "A", 500, 5, 1)], start);
  assert.equal(board.due(new Date(start.getTime() + READ_EVERY_MS - 1)), false);
  assert.equal(board.due(new Date(start.getTime() + READ_EVERY_MS)), true);
});

test("a reading cut off by a crash is dropped and the next one is stored cleanly", async () => {
  const dir = await fresh();
  const board = (await openLeaderboard(dir))._unsafeUnwrap();
  await board.record([leader(1, "A", 500, 5, 1)], at("2026-12-14T10:00:00Z"));
  await appendFile(join(dir, "readings.jsonl"), '{"at":"2026-12-14T11:0');
  const again = (await openLeaderboard(dir))._unsafeUnwrap();
  assert.equal(again.readings().length, 1);
  await again.record([leader(1, "A", 510, 6, 1)], at("2026-12-14T12:00:00Z"));
  assert.equal((await readFile(join(dir, "readings.jsonl"), "utf8")).trim().split("\n").length, 2);
  assert.ok((await openLeaderboard(dir)).isOk());
});

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const withoutRows = (html: string) => html.replace(/rowBg[12]/g, "gone");

test("the worker reads pages until one has no rows, keeping a player seen twice only once", async () => {
  const [page0, page5] = [fixture("leaderboard-page0.html"), fixture("leaderboard-page5.html")];
  const pages = [page0, page0, page5, withoutRows(page0)];
  const asked: string[] = [];
  const leaders = (await readLeaderboard({ get: (path) => (asked.push(path), okAsync(pages[asked.length - 1])) }))._unsafeUnwrap();
  assert.equal(asked.length, 4);
  assert.equal(leaders.length, 80);
  assert.equal(leaders[0].rank, 1);
});

test("a leaderboard with no players at all is an error, so it cannot overwrite a good one", async () => {
  const r = await readLeaderboard({ get: () => okAsync(withoutRows(fixture("leaderboard-page0.html"))) });
  assert.equal(r._unsafeUnwrapErr().kind, "parse");
});
