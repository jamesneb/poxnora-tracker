import { test } from "node:test";
import assert from "node:assert/strict";
import { okAsync, errAsync } from "neverthrow";
import { cycle, nextDelay } from "../src/worker/cycle.ts";
import type { PoxClient, PoxError } from "../src/worker/pox-client.ts";
import type { ServerApi } from "../src/worker/server-api.ts";
import type { PlayerRecord } from "../src/domain.ts";

const queued = (name: string): PlayerRecord => ({
  name, accountId: null, state: "queued", matches: [], complete: false, syncedAt: null, requestedAt: null, rating: null, rank: null, league: null,
});
const server: ServerApi = {
  queue: () => okAsync({ players: [queued("a"), queued("b")], leaderboardDue: true }),
  push: () => okAsync(undefined), leaderboard: () => okAsync(undefined), games: () => okAsync(undefined), seen: () => okAsync(undefined), match: () => okAsync(0), recorder: () => okAsync(undefined), health: () => okAsync(undefined),
};
const failing = (kind: PoxError["kind"]) => {
  const asked: string[] = [];
  const pox: PoxClient = { get: (path) => (asked.push(path), errAsync({ kind, detail: "" })) };
  return { asked, pox };
};
const quiet = () => undefined;

test("a blocked or refused worker stops at the first job instead of failing them all", async () => {
  for (const [kind, state] of [["challenge", "needs-chrome-visit"], ["keychain", "needs-keychain"], ["login-failed", "login-failed"]] as const) {
    const f = failing(kind);
    assert.equal((await cycle(f.pox, server, quiet))._unsafeUnwrap().state, state);
    assert.equal(f.asked.length, 1);
  }
});

test("a page the site serves badly does not stop the other jobs", async () => {
  const f = failing("http");
  assert.equal((await cycle(f.pox, server, quiet))._unsafeUnwrap().state, "site-error");
  assert.equal(f.asked.length, 3);
  assert.match(f.asked[2], /^\/rankings\//);
});

test("the pause doubles up to a limit while the site misbehaves, and resets once it recovers", () => {
  const bad = { state: "site-error", detail: "" } as const;
  assert.deepEqual([nextDelay(bad, 15_000, 15_000), nextDelay(bad, 110_000, 15_000)], [30_000, 120_000]);
  assert.equal(nextDelay({ state: "ok", detail: "" }, 120_000, 15_000), 15_000);
});
