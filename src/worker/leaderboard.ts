import { ResultAsync, okAsync, errAsync } from "neverthrow";
import { slug, type Leader } from "../domain.ts";
import { parseLeaderboardPage } from "../parse/leaderboard.ts";
import type { PoxClient } from "./pox-client.ts";
import type { SyncError } from "./sync.ts";

const MAX_PAGES = 500;
const parseErr = (detail: string): SyncError => ({ kind: "parse", detail });

/** Players can move between pages while the board is being read, so a name may be seen twice; the first sighting wins. */
const distinct = (leaders: Leader[]) => [...new Map(leaders.toReversed().map((l) => [slug(l.name), l])).values()].reverse();

/** Reads every page of the solo leaderboard. A page past the end has no rows. */
export function readLeaderboard(client: PoxClient, page = 0, found: Leader[] = []): ResultAsync<Leader[], SyncError> {
  if (page >= MAX_PAGES) return errAsync(parseErr(`leaderboard did not end after ${MAX_PAGES} pages`));
  return client
    .get(`/rankings/front.do?o=0&d=1&p=${page}`)
    .andThen((html) => parseLeaderboardPage(html).mapErr(parseErr))
    .andThen((rows) => {
      if (rows.length) return readLeaderboard(client, page + 1, [...found, ...rows]);
      return found.length ? okAsync(distinct(found)) : errAsync(parseErr("leaderboard is empty"));
    });
}
