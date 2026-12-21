import { ResultAsync, okAsync, errAsync } from "neverthrow";
import { mergeMatches, type Match, type PlayerRecord, type SyncUpdate, type WorkerHealth } from "../domain.ts";
import { parseHistoryPage, PAGE_SIZE } from "../parse/history.ts";
import { parseProfile, type Standing } from "../parse/profile.ts";
import type { PoxClient, PoxError } from "./pox-client.ts";

export type SyncError = PoxError | { kind: "parse"; detail: string };
export type Progress = (u: SyncUpdate) => ResultAsync<void, SyncError>;

const MAX_PAGES = 5000;
const PROGRESS_EVERY = 5;
/** A long copy stops here and carries on next turn, so that it never holds up a page that needs one request. About a minute. */
export const PAGES_PER_TURN = 40;
const parseErr = (detail: string): SyncError => ({ kind: "parse", detail });

export function healthOf(e: SyncError): WorkerHealth {
  if (e.kind === "challenge" || e.kind === "clearance") return { state: "needs-chrome-visit", detail: e.detail };
  if (e.kind === "keychain") return { state: "needs-keychain", detail: e.detail };
  if (e.kind === "login-failed") return { state: "login-failed", detail: e.detail };
  return { state: "site-error", detail: `${e.kind}: ${e.detail}` };
}

type Walk = { matches: Match[]; complete: boolean };
type Limits = { stopAtKnown: Set<string> | null; pages: number };
type Who = { name: string; accountId: number } & Standing;
type Ctx = { client: PoxClient; who: Who; progress: Progress };

function walk(c: Ctx, page: number, acc: Walk, limits: Limits, walked = 0): ResultAsync<Walk, SyncError> {
  if (walked >= MAX_PAGES) return errAsync(parseErr(`history did not end after ${MAX_PAGES} pages`));
  return c.client
    .get(`/account/matchhistory.do?i=${c.who.accountId}&p=${page}`)
    .andThen((html) => parseHistoryPage(html).mapErr(parseErr))
    .andThen((rows) => {
      const next: Walk = { matches: mergeMatches(acc.matches, rows), complete: rows.length < PAGE_SIZE };
      const reachedKnown = limits.stopAtKnown !== null && rows.some((r) => limits.stopAtKnown?.has(r.key));
      if (next.complete || reachedKnown || walked + 1 >= limits.pages) return okAsync(next);
      const report = (walked + 1) % PROGRESS_EVERY === 0
        ? c.progress({ ...c.who, state: "syncing", matches: next.matches, complete: false })
        : okAsync(undefined);
      return report.andThen(() => walk(c, page + 1, next, limits, walked + 1));
    });
}

function resolve(client: PoxClient, name: string): ResultAsync<Who | null, SyncError> {
  return client
    .get(`/users/viewprofile.do?u=${encodeURIComponent(name)}`)
    .andThen((html) => parseProfile(html, name).mapErr(parseErr))
    .map((p) => (p.kind === "found" ? { name: p.name, accountId: p.accountId, rating: p.rating, rank: p.rank, league: p.league } : null));
}

export function syncPlayer(client: PoxClient, name: string, existing: PlayerRecord | null, progress: Progress): ResultAsync<SyncUpdate, SyncError> {
  return resolve(client, name).andThen((who) => {
    if (!who) return okAsync<SyncUpdate, SyncError>({ name, accountId: null, state: "not-found", matches: [], complete: true, rating: null, rank: null, league: null });
    const c: Ctx = { client, who, progress };
    const known = existing?.matches ?? [];
    const oneTurn: Limits = { stopAtKnown: null, pages: PAGES_PER_TURN };
    // Stopping early among the newest matches would leave a hole that nothing goes back for, so this part has no limit.
    const newest = () => walk(c, 0, { matches: known, complete: false }, { stopAtKnown: new Set(known.map((m) => m.key)), pages: MAX_PAGES });
    const older = (w: Walk) => walk(c, Math.max(0, Math.floor(w.matches.length / PAGE_SIZE) - 1), w, oneTurn);
    const copied = !known.length
      ? walk(c, 0, { matches: [], complete: false }, oneTurn)
      : newest().andThen((w) => (w.complete || existing?.complete ? okAsync<Walk, SyncError>({ matches: w.matches, complete: true }) : older(w)));
    return copied.map((w): SyncUpdate => ({ ...who, state: w.complete ? "ready" : "syncing", matches: w.matches, complete: w.complete }));
  });
}
