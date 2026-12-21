import { test } from "node:test";
import assert from "node:assert/strict";
import { okAsync, errAsync } from "neverthrow";
import { createGameWatcher, parseGameLog } from "../src/worker/game-log.ts";
import type { LoggedGame } from "../src/domain.ts";

const launchedAt = Date.parse("2026-12-15T06:00:00Z");
const text = [
  "Loading Scene Lobby:LobbySceneV3 started @ 7.7", "Entering Quickmatch with deck: KF Archers",
  "Loading Scene Game:GameScene started @ 60.2", "Loading Scene Game:GameScene finished [0.9] @ 61", "Loading Scene Lobby:LobbySceneV3 started @ 660",
  "Loading Scene Game:GameScene started @ 700", "Loading Scene Lobby:LobbySceneV3 started @ 800",
  "Entering Quickmatch with deck: Split: FS/UD", "Loading Scene Game:GameScene started @ 900",
].join("\n");
const first: LoggedGame = { deck: "KF Archers", startedAt: "2026-12-15T06:01:00.000Z", endedAt: "2026-12-15T06:11:00.000Z" };

test("a log gives each deck's game its clock times; a game with no deck named, or still going, is left out", () => {
  assert.deepEqual(parseGameLog({ text, launchedAt, closedAt: null }), [first]);
});

test("once the log is closed, a game cut short ends when the log did", () => {
  const games = parseGameLog({ text, launchedAt, closedAt: launchedAt + 1_000_000 });
  assert.deepEqual(games[1], { deck: "Split: FS/UD", startedAt: "2026-12-15T06:15:00.000Z", endedAt: "2026-12-15T06:16:40.000Z" });
});

test("the watcher sends only when the games change, and tries again after a failure", async () => {
  let games: LoggedGame[] = [], up = false;
  const sent: number[] = [];
  const watch = createGameWatcher("Me", () => okAsync(games), (g) => (up ? (sent.push(g.games.length), okAsync(undefined)) : errAsync("down")));
  assert.equal((await watch())._unsafeUnwrap(), 0);
  games = [first];
  assert.equal((await watch())._unsafeUnwrapErr(), "down");
  up = true;
  assert.deepEqual([(await watch())._unsafeUnwrap(), (await watch())._unsafeUnwrap()], [1, 0]);
  assert.deepEqual(sent, [1]);
});
