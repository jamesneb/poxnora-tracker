import { ResultAsync, okAsync } from "neverthrow";
import type { PlayerRecord, SyncUpdate, WorkerHealth } from "../domain.ts";
import { readLeaderboard } from "./leaderboard.ts";
import type { PoxClient } from "./pox-client.ts";
import type { ServerApi } from "./server-api.ts";
import { healthOf, syncPlayer, type SyncError } from "./sync.ts";

export const OK: WorkerHealth = { state: "ok", detail: "" };
// Below the page's three-minute "fetcher is offline" limit, so a slow spell is not mistaken for a stopped worker.
const MAX_DELAY_MS = 2 * 60_000;
const network = (detail: string): SyncError => ({ kind: "network", detail });

type Job = { label: string; run: () => ResultAsync<string, SyncError> };

const playerJob = (pox: PoxClient, server: ServerApi, r: PlayerRecord): Job => ({
  label: r.name,
  run: () => {
    const progress = (u: SyncUpdate) => server.push(u).andThen(() => server.health(OK)).mapErr(network);
    return syncPlayer(pox, r.name, r, progress).andThen((u) =>
      server.push(u).mapErr(network).map(() => `${u.state}, ${u.matches.length} matches`),
    );
  },
});

const leaderboardJob = (pox: PoxClient, server: ServerApi): Job => ({
  label: "leaderboard",
  run: () => readLeaderboard(pox).andThen((leaders) => server.leaderboard(leaders).mapErr(network).map(() => `${leaders.length} players`)),
});

const runJob = (job: Job, log: (line: string) => void): ResultAsync<WorkerHealth, never> =>
  job.run()
    .map((done) => (log(`${job.label}: ${done}`), OK))
    .orElse((e) => (log(`${job.label}: ${e.kind}: ${e.detail}`), okAsync<WorkerHealth, never>(healthOf(e))));

/**
 * Fetches whatever the server wants, one job at a time, people's look-ups before the leaderboard.
 * A page the site serves badly affects one job, so the rest still run; a blocked account affects all of them, so the
 * cycle stops there.
 */
export function cycle(pox: PoxClient, server: ServerApi, log: (line: string) => void): ResultAsync<WorkerHealth, string> {
  return server.queue().andThen((work) => {
    const jobs = [...work.players.map((r) => playerJob(pox, server, r)), ...(work.leaderboardDue ? [leaderboardJob(pox, server)] : [])];
    return jobs.reduce<ResultAsync<WorkerHealth, string>>(
      (prev, job) =>
        prev.andThen((health) => {
          if (health.state !== "ok" && health.state !== "site-error") return okAsync(health);
          return runJob(job, log).map((next) => (next.state === "ok" ? health : next));
        }),
      okAsync(OK),
    );
  });
}

/** Doubles the pause while the site is misbehaving. Other states make no requests, so they keep the quick pace and recover fast. */
export const nextDelay = (health: WorkerHealth, lastMs: number, pollMs: number) =>
  health.state === "site-error" ? Math.max(pollMs, Math.min(lastMs * 2, MAX_DELAY_MS)) : pollMs;
