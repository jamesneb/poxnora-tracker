import { Result, ResultAsync, okAsync, errAsync } from "neverthrow";
import { z } from "zod";
import type { MatchPart } from "../match/events.ts";
import { WorkSchema, type Leader, type LoggedGames, type RecorderStatus, type SeenMatch, type SyncUpdate, type Work, type WorkerHealth } from "../domain.ts";

const HaveSchema = z.object({ have: z.number().int().min(0) });

export type ServerApi = {
  queue: () => ResultAsync<Work, string>;
  push: (u: SyncUpdate) => ResultAsync<void, string>;
  leaderboard: (leaders: Leader[]) => ResultAsync<void, string>;
  games: (g: LoggedGames) => ResultAsync<void, string>;
  seen: (matches: SeenMatch[]) => ResultAsync<void, string>;
  match: (part: MatchPart) => ResultAsync<number, string>;
  recorder: (s: RecorderStatus) => ResultAsync<void, string>;
  health: (h: WorkerHealth) => ResultAsync<void, string>;
};

export function createServerApi(base: string, token: string, doFetch: typeof fetch = fetch): ServerApi {
  const call = (method: string, path: string, body?: unknown) =>
    ResultAsync.fromPromise(
      doFetch(`${base.replace(/\/$/, "")}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      }).then(async (res) => ({ status: res.status, text: await res.text() })),
      (e) => `server unreachable: ${e instanceof Error ? e.message : e}`,
    ).andThen((r) => (r.status === 200 ? okAsync(r.text) : errAsync(`server answered ${r.status} to ${method} ${path}: ${r.text.slice(0, 200)}`)));

  return {
    queue: () =>
      call("GET", "/api/worker/queue").andThen((text) =>
        Result.fromThrowable(() => WorkSchema.parse(JSON.parse(text)), (e) => `bad queue from server: ${e instanceof Error ? e.message : e}`)(),
      ),
    push: (u) => call("PUT", "/api/worker/players", u).map(() => undefined),
    leaderboard: (leaders) => call("PUT", "/api/worker/leaderboard", { leaders }).map(() => undefined),
    games: (g) => call("PUT", "/api/worker/games", g).map(() => undefined),
    seen: (matches) => call("PUT", "/api/worker/seen", { matches }).map(() => undefined),
    match: (part) =>
      call("PUT", "/api/worker/match", part).andThen(Result.fromThrowable((text: string) => HaveSchema.parse(JSON.parse(text)).have, (e) => `bad answer from server: ${e instanceof Error ? e.message : e}`)),
    recorder: (s) => call("PUT", "/api/worker/recorder", s).map(() => undefined),
    health: (h) => call("PUT", "/api/worker/health", h).map(() => undefined),
  };
}
