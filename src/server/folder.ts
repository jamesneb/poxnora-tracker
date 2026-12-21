import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Result, ResultAsync } from "neverthrow";
import type { z } from "zod";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export type Folder<T> = { loaded: T[]; write: (key: string, value: T) => ResultAsync<T, string> };

/** A folder of JSON files, one per key. Writes happen one after another, and each replaces its file in a single step. */
export function openFolder<S extends z.ZodType>(dir: string, schema: S): ResultAsync<Folder<z.output<S>>, string> {
  type T = z.output<S>;
  let writes = Promise.resolve();
  const write = (key: string, value: T): ResultAsync<T, string> => {
    const file = join(dir, `${encodeURIComponent(key)}.json`);
    const done = writes.then(() => writeFile(`${file}.tmp`, JSON.stringify(value))).then(() => rename(`${file}.tmp`, file));
    writes = done.catch(() => undefined);
    return ResultAsync.fromPromise(done, (e) => `could not save ${key}: ${message(e)}`).map(() => value);
  };
  const load = (name: string): ResultAsync<T, string> =>
    ResultAsync.fromPromise(readFile(join(dir, name), "utf8"), message).andThen((text) =>
      Result.fromThrowable(() => schema.parse(JSON.parse(text)), (e) => `${name}: ${message(e)}`)());

  return ResultAsync.fromPromise(mkdir(dir, { recursive: true }).then(() => readdir(dir)), message)
    .andThen((names) => ResultAsync.combine(names.filter((n) => n.endsWith(".json")).map(load)))
    .map((loaded) => ({ loaded, write }));
}
