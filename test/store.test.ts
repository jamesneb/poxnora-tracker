import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore, isDue, MAX_WAITING, REFRESH_VIEWED_MS, WATCH_FOR_MS } from "../src/server/store.ts";
import type { PlayerRecord, SyncUpdate } from "../src/domain.ts";

const at = (iso: string) => new Date(iso);
const fresh = () => mkdtemp(join(tmpdir(), "pox-store-"));
const update = (name: string, over: Partial<SyncUpdate> = {}): SyncUpdate => ({
  name, accountId: 1, state: "ready", matches: [], complete: true, rating: 500, rank: 10, league: "Standard I - Solo League", ...over,
});
const ready = (over: Partial<PlayerRecord>): PlayerRecord => ({
  name: "a", accountId: 1, state: "ready", matches: [], complete: true, syncedAt: "2026-12-14T00:00:00Z", requestedAt: null,
  rating: null, rank: null, league: null, ...over,
});
const plus = (iso: string, ms: number) => new Date(Date.parse(iso) + ms);

test("viewing a new player queues it, a sync makes it ready, and both survive a restart", async () => {
  const dir = await fresh();
  const store = (await openStore(dir))._unsafeUnwrap();
  assert.equal((await store.view("Stickman12345", at("2026-12-14T00:00:00Z")))._unsafeUnwrap().state, "queued");
  assert.deepEqual(store.due(at("2026-12-14T00:00:01Z"), 3).map((r) => r.name), ["Stickman12345"]);
  await store.apply(update("stickman12345"), at("2026-12-14T00:01:00Z"));
  const reopened = (await openStore(dir))._unsafeUnwrap();
  const r = reopened.get("STICKMAN12345")!;
  assert.deepEqual([r.name, r.state, r.syncedAt, r.rating], ["stickman12345", "ready", "2026-12-14T00:01:00.000Z", 500]);
  assert.deepEqual(reopened.due(at("2026-12-14T00:02:00Z"), 3), []);
});

test("a player refreshes every few minutes while the page is open, and never once it is closed", () => {
  const t = "2026-12-14T00:00:00Z";
  const viewed = ready({ requestedAt: t });
  assert.equal(isDue(viewed, plus(t, REFRESH_VIEWED_MS - 1)), false);
  assert.equal(isDue(viewed, plus(t, REFRESH_VIEWED_MS + 1)), true);
  assert.equal(isDue(viewed, plus(t, WATCH_FOR_MS + 1)), false);
  assert.equal(isDue(ready({}), plus(t, WATCH_FOR_MS + 1)), false);
  assert.equal(isDue(ready({ complete: false }), plus(t, 1)), true);
});

test("an open page's quick update goes first, then new look-ups, and long copies last", async () => {
  const store = (await openStore(await fresh()))._unsafeUnwrap();
  for (const name of ["Open", "Unfinished"]) await store.view(name, at("2026-12-14T00:00:00Z"));
  await store.apply(update("Open"), at("2026-12-14T00:00:01Z"));
  await store.apply(update("Unfinished", { state: "syncing", complete: false }), at("2026-12-14T00:00:02Z"));
  await store.view("Someone", at("2026-12-14T00:12:00Z"));
  assert.deepEqual(store.due(at("2026-12-14T00:12:00Z"), 3).map((r) => r.name), ["Open", "Someone", "Unfinished"]);
});

test("only so many new players can wait at once", async () => {
  const store = (await openStore(await fresh()))._unsafeUnwrap();
  for (let i = 0; i < MAX_WAITING; i++) await store.view(`p${i}`, at("2026-12-14T00:00:00Z"));
  assert.equal((await store.view("one-more", at("2026-12-14T00:00:00Z")))._unsafeUnwrapErr(), "too-many-waiting");
});

test("a progress update keeps the last finished sync time", async () => {
  const store = (await openStore(await fresh()))._unsafeUnwrap();
  await store.view("a", at("2026-12-14T00:00:00Z"));
  await store.apply(update("a", { state: "syncing", complete: false }), at("2026-12-14T00:05:00Z"));
  assert.equal(store.get("a")!.syncedAt, null);
});
