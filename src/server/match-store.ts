import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import { Result, ResultAsync, errAsync, okAsync } from "neverthrow";
import { analyze, digestOf, type Analysis, type Digest } from "../match/analyze.ts";
import { MatchFileSchema, type MatchFile, type MatchPart } from "../match/events.ts";

const SAVE_EVERY_MS = 30_000;
const LIVE_FOR_MS = 15 * 60_000;
const KEPT = 8;
const ENDING = ".json.gz";
const [zip, unzip] = [promisify(gzip), promisify(gunzip)];
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const parse = Result.fromThrowable((text: string) => MatchFileSchema.parse(JSON.parse(text)), message);

export type MatchStore = {
  add: (part: MatchPart) => ResultAsync<number, string>;
  digests: () => Digest[];
  live: () => string | null;
  version: (id: string) => string;
  open: (id: string) => ResultAsync<Analysis | null, string>;
};
type Current = { file: MatchFile; touched: number; saved: number };

export function openMatches(dir: string, now: () => Date): ResultAsync<MatchStore, string> {
  const digests = new Map<string, Digest>();
  const opened = new Map<string, { version: string; analysis: Analysis }>();
  let current: Current | null = null;
  let writes: Promise<unknown> = Promise.resolve();

  const path = (id: string) => join(dir, `${id}${ENDING}`);
  const load = (id: string) => ResultAsync.fromPromise(readFile(path(id)).then((b) => unzip(b)), message).andThen((b) => parse(b.toString("utf8")).mapErr((e) => `${id}: ${e}`));
  const save = (file: MatchFile): ResultAsync<void, string> => {
    const text = JSON.stringify(file);
    const done = writes.then(() => zip(text)).then((b) => writeFile(`${path(file.id)}.tmp`, b)).then(() => rename(`${path(file.id)}.tmp`, path(file.id)));
    writes = done.catch(() => undefined);
    return ResultAsync.fromPromise(done, (e) => `could not save match ${file.id}: ${message(e)}`);
  };
  const version = (id: string) => (current?.file.id === id ? `${current.file.events.length}${current.file.over ? "!" : ""}` : "saved");
  const remember = (id: string, analysis: Analysis) => {
    opened.delete(id);
    opened.set(id, { version: version(id), analysis });
    if (opened.size > KEPT) opened.delete([...opened.keys()][0]);
    return analysis;
  };
  const finish = (file: MatchFile) => void digests.set(file.id, digestOf(analyze(file)));

  const add = (part: MatchPart): ResultAsync<number, string> => {
    const at = now().getTime();
    const before = current;
    if (before?.file.id !== part.id) {
      if (part.from > 0) return okAsync(0);
      if (before && !before.file.over) finish(before.file);
      current = { file: { id: part.id, me: part.me, over: false, events: [] }, touched: at, saved: 0 };
    }
    const c = current as Current;
    if (part.from !== c.file.events.length) return okAsync(c.file.events.length);
    const ending = part.over && !c.file.over;
    c.file.events.push(...part.events);
    c.file.over = part.over;
    c.touched = at;
    const leaving = before && before !== c && !before.file.over ? save(before.file) : okAsync<void, string>(undefined);
    if (!ending && at - c.saved < SAVE_EVERY_MS) return leaving.map(() => c.file.events.length);
    c.saved = at;
    if (ending) finish(c.file);
    return leaving.andThen(() => save(c.file)).map(() => c.file.events.length);
  };

  const store: MatchStore = {
    add, version,
    digests: () => [...digests.values()].sort((a, b) => b.startedAt - a.startedAt),
    live: () => (current && !current.file.over && now().getTime() - current.touched < LIVE_FOR_MS ? current.file.id : null),
    open: (id) => {
      const kept = opened.get(id);
      if (kept && kept.version === version(id)) return okAsync(kept.analysis);
      if (current?.file.id === id) return okAsync(remember(id, analyze(current.file)));
      return digests.has(id) ? load(id).map((file) => remember(id, analyze(file))) : okAsync(null);
    },
  };
  return ResultAsync.fromPromise(mkdir(dir, { recursive: true }).then(() => readdir(dir)), message)
    .andThen((names) => names.filter((n) => n.endsWith(ENDING)).reduce<ResultAsync<void, string>>(
      (done, name) => done.andThen(() => load(name.slice(0, -ENDING.length))).map(finish).orElse((e) => (console.error(`[server] skipped a saved match: ${e}`), okAsync(undefined))),
      okAsync(undefined)))
    .map(() => store)
    .orElse((e) => errAsync(`matches: ${e}`));
}
