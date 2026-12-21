import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { okAsync, errAsync } from "neverthrow";
import { PAGES_PER_TURN, syncPlayer } from "../src/worker/sync.ts";
import type { PoxClient } from "../src/worker/pox-client.ts";
import type { PlayerRecord, SyncUpdate } from "../src/domain.ts";

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const page0 = fixture("history-page0.html");
const pastEnd = fixture("history-past-end.html");

function site(pages: Record<number, string>) {
  const asked: string[] = [];
  const client: PoxClient = {
    get: (path) => {
      asked.push(path);
      if (path.toLowerCase().startsWith("/users/viewprofile.do?u=stickman12345")) return okAsync(fixture("profile-found.html"));
      if (path.startsWith("/users/viewprofile.do")) return okAsync(fixture("profile-unknown.html"));
      const p = Number(path.match(/&p=(\d+)/)?.[1]);
      return pages[p] !== undefined ? okAsync(pages[p]) : okAsync(pastEnd);
    },
  };
  return { asked, client };
}

const noProgress = () => okAsync<void, never>(undefined);
const record = (over: Partial<PlayerRecord>): PlayerRecord => ({
  name: "stickman12345", accountId: 5448123, state: "ready", matches: [], complete: true, syncedAt: null, requestedAt: "2026-12-14T00:00:00Z",
  rating: null, rank: null, league: null, ...over,
});

test("a new player is looked up by name, then their whole history is walked to the end", async () => {
  const s = site({ 0: page0 });
  const u = (await syncPlayer(s.client, "STICKMAN12345", null, noProgress))._unsafeUnwrap();
  assert.equal(u.name, "stickman12345");
  assert.equal(u.accountId, 5448123);
  assert.equal(u.state, "ready");
  assert.equal(u.complete, true);
  assert.equal(u.matches.length, 20);
  assert.deepEqual(s.asked.slice(1), ["/account/matchhistory.do?i=5448123&p=0", "/account/matchhistory.do?i=5448123&p=1"]);
});

test("an unknown name is not found and fetches no history", async () => {
  const s = site({});
  const u = (await syncPlayer(s.client, "zz_nobody", null, noProgress))._unsafeUnwrap();
  assert.deepEqual([u.state, u.matches.length, s.asked.length], ["not-found", 0, 1]);
});

test("a refresh of a complete history stops at the first page holding a known match", async () => {
  const s = site({ 0: page0, 1: page0 });
  const known = (await syncPlayer(site({ 0: page0 }).client, "stickman12345", null, noProgress))._unsafeUnwrap();
  const u = (await syncPlayer(s.client, "stickman12345", record({ matches: known.matches.slice(5) }), noProgress))._unsafeUnwrap();
  assert.deepEqual(s.asked.slice(1), ["/account/matchhistory.do?i=5448123&p=0"]);
  assert.equal(u.matches.length, 20);
  assert.deepEqual([u.rating, u.rank], [574, 256]);
});

test("an interrupted backfill resumes near where it stopped and runs to the end", async () => {
  const s = site({ 0: page0 });
  const known = (await syncPlayer(site({ 0: page0 }).client, "stickman12345", null, noProgress))._unsafeUnwrap();
  const u = (await syncPlayer(s.client, "stickman12345", record({ matches: known.matches, complete: false }), noProgress))._unsafeUnwrap();
  assert.equal(u.complete, true);
  assert.deepEqual(s.asked.slice(1), ["/account/matchhistory.do?i=5448123&p=0", "/account/matchhistory.do?i=5448123&p=0", "/account/matchhistory.do?i=5448123&p=1"]);
});

test("progress is reported every few pages during a long backfill, and its failure stops the walk", async () => {
  const pages = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i, page0.replaceAll("2026-12-", `2026-${String(12 - (i % 12)).padStart(2, "0")}-`)]));
  const reports: SyncUpdate[] = [];
  const ok = await syncPlayer(site(pages).client, "stickman12345", null, (u) => (reports.push(u), okAsync(undefined)));
  assert.ok(ok.isOk());
  assert.deepEqual(reports.map((r) => r.state), ["syncing", "syncing"]);
  const failing = await syncPlayer(site(pages).client, "stickman12345", null, () => errAsync({ kind: "network" as const, detail: "server down" }));
  assert.equal(failing._unsafeUnwrapErr().detail, "server down");
});

test("a long copy stops after its turn, and the next turns finish it without losing a match", async () => {
  const day = (i: number) => new Date(Date.UTC(2026, 0, 400 - i * 2)).toISOString().slice(0, 10);
  const rowsOn = (i: number) => page0.replaceAll(/20\d\d-\d\d-\d\d(?= \d\d:\d\d:\d\d)/g, day(i)).replaceAll(/[A-Z][a-z]{2} \d{1,2}, 20\d\d(?=,? \d{1,2}:\d\d:\d\d)/g, () => {
    const [y, m, d] = day(i).split("-").map(Number);
    return `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]} ${d}, ${y}`;
  });
  const total = PAGES_PER_TURN + 10;
  const s = site(Object.fromEntries(Array.from({ length: total }, (_, i) => [i, rowsOn(i)])));
  const first = (await syncPlayer(s.client, "stickman12345", null, noProgress))._unsafeUnwrap();
  assert.deepEqual([first.state, first.complete, first.matches.length], ["syncing", false, PAGES_PER_TURN * 20]);
  const second = (await syncPlayer(s.client, "stickman12345", record({ ...first, syncedAt: null }), noProgress))._unsafeUnwrap();
  assert.deepEqual([second.state, second.complete, second.matches.length], ["ready", true, total * 20]);
});
