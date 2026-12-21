import type { IncomingMessage, ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { Result, okAsync, errAsync, type ResultAsync } from "neverthrow";
import type { z } from "zod";
import { DeckLabelSchema, LeaderboardSchema, LoggedGamesSchema, SeenMatchesSchema, PLAYER_NAME, SyncUpdateSchema, WorkerHealthSchema, type RecorderStatus, type Work, type WorkerHealth } from "../domain.ts";
import type { DeckStore } from "./deck-store.ts";
import { matchPart, matchRoute, recorderSeen } from "./match-routes.ts";
import type { MatchStore } from "./match-store.ts";
import type { SeenStore } from "./seen-store.ts";
import type { Store } from "./store.ts";
import { RANGES, isRange, type Range } from "./buckets.ts";
import type { Leaderboard } from "./leaderboard.ts";
import { computeOverview, type Overview } from "./overview.ts";
import { playerPage } from "./player-page.ts";
import { acceptsGzip, readJson, sendJson, sendError } from "./http.ts";

export type RecorderSeen = RecorderStatus & { seenAt: number };
export type Health = { state: WorkerHealth["state"] | "not-seen"; detail: string; seenAt: string | null };
type Cached = { stamp: string; overview: Overview };
export type Ctx = { store: Store; decks: DeckStore; seen: SeenStore; matches: MatchStore; board: Leaderboard; token: string; health: Health; recorder: RecorderSeen | null; now: () => Date; overviews: Map<Range, Cached> };

const UPDATE_LIMIT = 32 * 1024 * 1024;
const LEADERBOARD_LIMIT = 4 * 1024 * 1024;
const GAMES_LIMIT = 2 * 1024 * 1024;
const SMALL_LIMIT = 64 * 1024;
const QUEUE_SIZE = 3;

const authorized = (req: IncomingMessage, token: string) => {
  const given = Buffer.from((req.headers.authorization ?? "").replace(/^Bearer /, ""));
  const want = Buffer.from(token);
  return given.length === want.length && timingSafeEqual(given, want);
};

const decode = Result.fromThrowable(decodeURIComponent, () => "malformed escape");
const decodeName = (raw: string) => decode(raw).map((n) => (PLAYER_NAME.test(n) ? n : null)).unwrapOr(null);
const BAD_NAME = "player names are 1-32 letters, digits, spaces, dots, dashes or underscores";
const BAD_RANGE = `range must be one of ${RANGES.join(", ")}`;

export const body = <S extends z.ZodType>(req: IncomingMessage, schema: S, limit: number): ResultAsync<z.output<S>, string> =>
  readJson(req, limit).andThen((raw) => {
    const parsed = schema.safeParse(raw);
    return parsed.success ? okAsync<z.output<S>, string>(parsed.data) : errAsync<z.output<S>, string>(`bad request: ${parsed.error.message}`);
  });

function overview(c: Ctx, range: Range): Overview {
  const stamp = `${c.store.version()}|${c.board.readings().length}|${c.now().toISOString().slice(0, 13)}`;
  const hit = c.overviews.get(range);
  if (hit?.stamp === stamp) return hit.overview;
  const fresh = computeOverview({ latest: c.board.latest(), readings: c.board.readings(), records: c.store.all() }, range, c.now());
  c.overviews.set(range, { stamp, overview: fresh });
  return fresh;
}

export function handleApi(c: Ctx, req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> | void {
  const path = url.pathname;
  const route = `${req.method} ${path}`;
  const gzip = acceptsGzip(req);

  if (route === "GET /api/health") return sendJson(res, 200, c.health);

  if (route === "GET /api/overview") {
    const range = url.searchParams.get("range") ?? "30";
    if (!isRange(range)) return sendError(res, 400, BAD_RANGE);
    return sendJson(res, 200, { overview: overview(c, range), worker: c.health }, gzip);
  }

  if (req.method === "GET" && path.startsWith("/api/matches")) return matchRoute(c, res, url, gzip);

  const player = path.match(/^\/api\/players\/([^/]+)$/);
  if (req.method === "GET" && player) {
    const name = decodeName(player[1]);
    if (!name) return sendError(res, 400, BAD_NAME);
    const range = url.searchParams.get("range") ?? "all";
    if (!isRange(range)) return sendError(res, 400, BAD_RANGE);
    return c.store.view(name, c.now()).match(
      (record) => sendJson(res, 200, { ...playerPage({ record, book: c.decks.get(name), seen: c.seen.all(), latest: c.board.latest() }, range, c.now()), worker: c.health }, gzip),
      (e) => (e === "too-many-waiting" ? sendError(res, 429, "too many players are waiting to be fetched; try again in a few minutes") : sendError(res, 500, e)),
    );
  }

  // Open to anyone who can see the page, like the page itself. It can only name factions for decks already logged.
  const decks = path.match(/^\/api\/players\/([^/]+)\/decks$/);
  if (req.method === "PUT" && decks) {
    const name = decodeName(decks[1]);
    if (!name) return sendError(res, 400, BAD_NAME);
    return body(req, DeckLabelSchema, SMALL_LIMIT)
      .andThen((l) => c.decks.label(name, l))
      .match(() => sendJson(res, 200, { saved: true }), (e) => sendError(res, 400, e));
  }

  if (!path.startsWith("/api/worker/")) return sendError(res, 404, "not found");
  if (!authorized(req, c.token)) return sendError(res, 401, "worker token required");

  if (route === "GET /api/worker/queue") {
    const work: Work = { players: c.store.due(c.now(), QUEUE_SIZE), leaderboardDue: c.board.due(c.now()) };
    return sendJson(res, 200, work, gzip);
  }

  if (route === "PUT /api/worker/players")
    return body(req, SyncUpdateSchema, UPDATE_LIMIT)
      .andThen((u) => c.store.apply(u, c.now()))
      .match((r) => sendJson(res, 200, { saved: r.name, matches: r.matches.length }), (e) => sendError(res, 400, e));

  if (route === "PUT /api/worker/leaderboard")
    return body(req, LeaderboardSchema, LEADERBOARD_LIMIT)
      .andThen((b) => c.board.record(b.leaders, c.now()))
      .match((r) => sendJson(res, 200, { changed: r.changes.length }), (e) => sendError(res, 400, e));

  if (route === "PUT /api/worker/games")
    return body(req, LoggedGamesSchema, GAMES_LIMIT)
      .andThen((g) => c.decks.record(g))
      .match((b) => sendJson(res, 200, { games: b.games.length }), (e) => sendError(res, 400, e));

  if (route === "PUT /api/worker/seen")
    return body(req, SeenMatchesSchema, GAMES_LIMIT)
      .andThen((s) => c.seen.record(s.matches))
      .match((s) => sendJson(res, 200, { matches: s.matches.length }), (e) => sendError(res, 400, e));

  if (route === "PUT /api/worker/match") return matchPart(c, req, res);
  if (route === "PUT /api/worker/recorder") return recorderSeen(c, req, res);

  if (route === "PUT /api/worker/health")
    return body(req, WorkerHealthSchema, SMALL_LIMIT).match(
      (h) => (Object.assign(c.health, h, { seenAt: c.now().toISOString() }), sendJson(res, 200, c.health)),
      (e) => sendError(res, 400, e),
    );

  return sendError(res, 404, "not found");
}
