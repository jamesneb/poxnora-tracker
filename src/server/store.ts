import { ResultAsync, okAsync, errAsync } from "neverthrow";
import { PlayerRecordSchema, slug, type PlayerRecord, type SyncUpdate } from "../domain.ts";
import { openFolder } from "./folder.ts";

export const REFRESH_VIEWED_MS = 10 * 60_000;
/** An open page asks again every minute, so this is "somebody has the page open, or only just closed it". */
export const WATCH_FOR_MS = 15 * 60_000;
export const RETRY_NOT_FOUND_MS = 24 * 3600_000;
export const MAX_WAITING = 25;
const VIEW_WRITE_GAP_MS = 60_000;

export type Store = {
  get: (name: string) => PlayerRecord | undefined;
  all: () => PlayerRecord[];
  version: () => number;
  view: (name: string, now: Date) => ResultAsync<PlayerRecord, "too-many-waiting" | string>;
  due: (now: Date, limit: number) => PlayerRecord[];
  apply: (u: SyncUpdate, now: Date) => ResultAsync<PlayerRecord, string>;
};

const age = (iso: string | null, now: Date) => (iso ? now.getTime() - Date.parse(iso) : Infinity);
const viewedRecently = (r: PlayerRecord, now: Date) => age(r.requestedAt, now) < WATCH_FOR_MS;

export function isDue(r: PlayerRecord, now: Date): boolean {
  const synced = age(r.syncedAt, now);
  if (r.state === "queued") return true;
  if (r.state === "not-found") return viewedRecently(r, now) && age(r.requestedAt, now) < synced && synced > RETRY_NOT_FOUND_MS;
  if (!r.complete) return true;
  return viewedRecently(r, now) && synced > REFRESH_VIEWED_MS;
}

/** Updates to an open page, which take a request or two, then first look-ups, then unfinished copies, open pages first. */
const priority = (r: PlayerRecord, now: Date) => {
  if (r.state === "queued") return 1;
  const open = viewedRecently(r, now);
  return r.complete ? (open ? 0 : 4) : open ? 2 : 3;
};

const blank = (name: string, requestedAt: string): PlayerRecord => ({
  name: name.trim(), accountId: null, state: "queued", matches: [], complete: false, syncedAt: null, requestedAt, rating: null, rank: null, league: null,
});

export function openStore(dir: string): ResultAsync<Store, string> {
  return openFolder(dir, PlayerRecordSchema).map(({ loaded, write }) => {
    const records = new Map(loaded.map((r) => [slug(r.name), r]));
    let version = 0;
    const save = (r: PlayerRecord): ResultAsync<PlayerRecord, string> => {
      records.set(slug(r.name), r);
      version++;
      return write(slug(r.name), r);
    };
    const store: Store = {
      get: (name) => records.get(slug(name)),
      all: () => [...records.values()],
      version: () => version,
      view: (name, now) => {
        const found = records.get(slug(name));
        const at = now.toISOString();
        if (found) return age(found.requestedAt, now) > VIEW_WRITE_GAP_MS ? save({ ...found, requestedAt: at }) : okAsync(found);
        const waiting = [...records.values()].filter((r) => r.state === "queued").length;
        if (waiting >= MAX_WAITING) return errAsync("too-many-waiting");
        return save(blank(name, at));
      },
      due: (now, limit) =>
        [...records.values()]
          .filter((r) => isDue(r, now))
          .sort((a, b) => priority(a, now) - priority(b, now) || (a.syncedAt ?? "").localeCompare(b.syncedAt ?? ""))
          .slice(0, limit),
      apply: (u, now) => {
        const prev = records.get(slug(u.name));
        if (!prev) return errAsync(`no request for ${u.name}`);
        return save({ ...prev, ...u, syncedAt: u.state === "syncing" ? prev.syncedAt : now.toISOString() });
      },
    };
    return store;
  });
}
