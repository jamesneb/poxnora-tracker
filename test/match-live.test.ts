import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "../src/server/app.ts";
import { createRecorderStatus } from "../src/recorder/status.ts";
import { createMatchReader } from "../src/wire/match-reader.ts";
import { createMatchFeed } from "../src/worker/match-feed.ts";
import { createServerApi } from "../src/worker/server-api.ts";
import { frames, words } from "./match-fixture.ts";

const token = "t".repeat(24);
const publicDir = fileURLToPath(new URL("../public", import.meta.url));
const start = async (dataDir: string) => {
  const app = (await createApp({ dataDir, publicDir, token }))._unsafeUnwrap();
  await new Promise<void>((r) => app.listen(0, "127.0.0.1", r));
  return { app, base: `http://127.0.0.1:${(app.address() as AddressInfo).port}` };
};
const get = async (base: string, path: string) => (await fetch(`${base}${path}`)).json() as Promise<any>;

test("a match is followed live, survives a server restart, and is kept when it ends", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "pox-match-"));
  let { app, base } = await start(dataDir);
  const feed = createMatchFeed("ImbaGosu", (part) => createServerApi(base, token).match(part));
  const read = createMatchReader(() => words);
  const play = (from: number, to: number) => frames.slice(from, to).forEach((f) => { const r = read(f); if (r) feed.add(r); });
  const settle = async () => { while ((await feed.flush())._unsafeUnwrap() > 0); };

  assert.equal((await get(base, "/api/matches/live")).waiting, true);
  play(0, 100);
  await settle();
  const first = await get(base, "/api/matches/live");
  assert.deepEqual([first.live, first.match.over, first.match.winner], [true, false, null]);
  assert.equal((await get(base, `/api/matches/live?version=${encodeURIComponent(first.version)}`)).unchanged, true);

  app.close();
  ({ app, base } = await start(dataDir));
  play(100, 200);
  await settle();
  const second = await get(base, "/api/matches/live");
  assert.ok(second.match.turns.length > first.match.turns.length);
  assert.equal(second.match.turns[0].n, 1);

  play(200, frames.length);
  await settle();
  assert.equal((await get(base, "/api/matches/live")).waiting, true);
  app.close();
  ({ app, base } = await start(dataDir));
  const { matches, champions } = await get(base, "/api/matches");
  assert.deepEqual([matches.length, matches[0].won, matches[0].turns], [1, true, 34]);
  assert.equal(champions[0].matches, 1);
  const kept = await get(base, `/api/matches/${matches[0].id}`);
  assert.deepEqual([kept.live, kept.match.units.length], [false, 36]);
  assert.equal((await fetch(`${base}/api/matches/..%2fseen`)).status, 404);
  assert.equal((await fetch(`${base}/api/matches/20200101-000000000`)).status, 404);
  app.close();
});

test("the live page knows whether the recorder is off, waiting for the game, ready, late or unable to listen", async () => {
  const { app, base } = await start(await mkdtemp(join(tmpdir(), "pox-recorder-")));
  const api = createServerApi(base, token);
  const status = createRecorderStatus();
  const shown = async () => {
    (await api.recorder(status.now()))._unsafeUnwrap();
    return (await get(base, "/api/matches/live")).recorder.state;
  };
  assert.equal((await get(base, "/api/matches/live")).recorder.state, "off");
  assert.equal(await shown(), "cannot-listen");
  status.heard("started on en0, but nothing has arrived from the Pox Nora server yet", "waiting");
  assert.equal(await shown(), "waiting");
  status.heard("listening on en0", "listening");
  assert.equal(await shown(), "listening");

  const late = createMatchReader(() => words);
  for (const f of frames.slice(100, 200)) status.saw(f, late(f) !== null);
  assert.equal(await shown(), "joined-late");
  for (const f of frames.slice(200)) status.saw(f, late(f) !== null);
  assert.equal(await shown(), "listening");

  for (const f of frames) status.saw(f, late(f) !== null);
  assert.equal(await shown(), "listening");
  app.close();
});
