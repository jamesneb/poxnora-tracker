import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { request } from "node:http";
import { fileURLToPath } from "node:url";
import { createApp } from "../src/server/app.ts";
import { createServerApi } from "../src/worker/server-api.ts";

const publicDir = fileURLToPath(new URL("../public", import.meta.url));
const token = "t".repeat(24);

async function running(t: TestContext) {
  const app = (await createApp({ dataDir: await mkdtemp(join(tmpdir(), "pox-app-")), publicDir, token }))._unsafeUnwrap();
  await new Promise<void>((r) => app.listen(0, "127.0.0.1", r));
  t.after(() => app.close());
  const { port } = app.address() as AddressInfo;
  /** Sends the path exactly as given; `fetch` would tidy it first. */
  const raw = (path: string) =>
    new Promise<number>((resolve, reject) => request({ port, host: "127.0.0.1", path }, (res) => (res.resume(), resolve(res.statusCode ?? 0))).on("error", reject).end());
  return { base: `http://127.0.0.1:${port}`, raw };
}

test("every page file is served, and both page addresses give the shell", async (t) => {
  const { base } = await running(t);
  for (const f of await readdir(publicDir)) assert.equal((await fetch(`${base}/${f}`)).status, 200, f);
  for (const p of ["/", "/p/ImbaGosu"]) assert.match(await (await fetch(base + p)).text(), /<!doctype html>/i);
});

test("malformed or prying addresses get an error and leave the server running", async (t) => {
  const { raw } = await running(t);
  assert.equal(await raw("/api/players/%E0%A4%A"), 400);
  assert.equal(await raw("//"), 400);
  assert.equal(await raw("/../.env"), 404);
  assert.equal(await raw("/..%2f.env"), 404);
  assert.equal(await raw("/healthz"), 200);
});

test("the worker's client and the server agree: a reading goes in and the overview shows it", async (t) => {
  const { base } = await running(t);
  const api = createServerApi(base, token);
  assert.deepEqual((await api.queue())._unsafeUnwrap(), { players: [], leaderboardDue: true });
  (await api.leaderboard([{ rank: 1, name: "A", rating: 500, wins: 5, losses: 1 }]))._unsafeUnwrap();
  assert.equal((await api.queue())._unsafeUnwrap().leaderboardDue, false);
  const { overview } = (await (await fetch(`${base}/api/overview`)).json()) as { overview: { players: { name: string }[] } };
  assert.deepEqual(overview.players.map((p) => p.name), ["A"]);
  assert.ok((await createServerApi(base, "wrong").queue()).isErr());
});

test("logged games show up as decks on the player's page, where the factions can be corrected", async (t) => {
  const { base } = await running(t);
  const api = createServerApi(base, token);
  const match = { key: "k", playedAt: "2026-12-15T06:09:00", winners: ["Me"], losers: ["B"], type: "1v1", ranked: true, map: "M", ratingChange: 5, durationMinutes: 8 };
  const page = async () => (await (await fetch(`${base}/api/players/Me`)).json()) as { stats: { factions: { played: unknown; faced: unknown } }; matches: { deck?: string }[] };
  const label = (body: unknown) => fetch(`${base}/api/players/Me/decks`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  await page();
  (await api.push({ name: "Me", accountId: 1, state: "ready", matches: [match], complete: true, rating: 500, rank: 1, league: null }))._unsafeUnwrap();
  (await api.games({ player: "me", games: [{ deck: "KF Archers", startedAt: "2026-12-15T06:00:00.000Z", endedAt: "2026-12-15T06:10:00.000Z" }] }))._unsafeUnwrap();
  const before = await page();
  assert.equal(before.matches[0].deck, "KF Archers");
  assert.deepEqual(before.stats.factions.played, [{ label: "K'thir Forest", games: 1, wins: 1 }]);
  assert.equal((await label({ deck: "KF Archers", factions: ["Savage Tundra"] })).status, 200);
  assert.deepEqual((await page()).stats.factions.played, [{ label: "Savage Tundra", games: 1, wins: 1 }]);
  assert.equal((await label({ deck: "KF Archers", factions: ["Not a faction"] })).status, 400);
  assert.equal((await label({ deck: "Never played", factions: [] })).status, 400);
  const side = (name: string, faction: "Shattered Peaks" | "Underdepths") => [{ name, factions: [faction], runes: [] }];
  (await api.seen([{ startedAt: "2026-12-15T06:00:00.000Z", endedAt: "2026-12-15T06:09:05.000Z", winners: side("Me", "Underdepths"), losers: side("b", "Shattered Peaks") }]))._unsafeUnwrap();
  const after = (await page()).stats.factions;
  assert.deepEqual([after.played, after.faced], [[{ label: "Underdepths", games: 1, wins: 1 }], [{ label: "Shattered Peaks", games: 1, wins: 1 }]]);
});
