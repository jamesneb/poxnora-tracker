import { appendFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Result, ResultAsync, okAsync, errAsync } from "neverthrow";
import { z } from "zod";
import { LeaderSchema, slug, type Leader } from "../domain.ts";

export const READ_EVERY_MS = 60 * 60_000;

const ChangeSchema = LeaderSchema.omit({ rank: true });
export type Change = z.infer<typeof ChangeSchema>;
const ReadingSchema = z.object({ at: z.string(), changes: z.array(ChangeSchema) });
export type Reading = z.infer<typeof ReadingSchema>;
const LatestSchema = z.object({ at: z.string(), leaders: z.array(LeaderSchema) });
export type Latest = z.infer<typeof LatestSchema>;

/**
 * Every hourly reading of the leaderboard.
 *
 * `readings.jsonl` gains one line per reading, holding only the players whose rating or record changed, so a year of
 * hourly readings stays small. Rank is left out because one game shifts the rank of many idle players; `latest.json`
 * holds the last reading whole, ranks included.
 */
export type Leaderboard = {
  latest: () => Latest | null;
  readings: () => readonly Reading[];
  due: (now: Date) => boolean;
  record: (leaders: Leader[], now: Date) => ResultAsync<Reading, string>;
};

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const parseAs = <T>(schema: z.ZodType<T>, file: string) =>
  Result.fromThrowable((text: string) => schema.parse(JSON.parse(text)), (e) => `${file}: ${message(e)}`);
const missing = (e: unknown) => e instanceof Error && "code" in e && e.code === "ENOENT";
const readOr = (file: string, fallback: string) =>
  ResultAsync.fromPromise(readFile(file, "utf8").catch((e: unknown) => (missing(e) ? fallback : Promise.reject(e))), message);

const sameRecord = (a: Change | undefined, b: Leader) => a !== undefined && a.rating === b.rating && a.wins === b.wins && a.losses === b.losses;

export function openLeaderboard(dir: string): ResultAsync<Leaderboard, string> {
  const readingsFile = join(dir, "readings.jsonl");
  const latestFile = join(dir, "latest.json");

  /** A crash mid-append leaves a line with no newline. It is cut off here, or the next reading would be glued onto it. */
  const wholeLines = (text: string): ResultAsync<string[], string> => {
    const whole = text.slice(0, text.lastIndexOf("\n") + 1);
    const lines = whole.split("\n").filter(Boolean);
    return whole === text ? okAsync(lines) : ResultAsync.fromPromise(writeFile(readingsFile, whole), message).map(() => lines);
  };

  const build = (readings: Reading[], last: Latest | null): Leaderboard => {
    const state = new Map(readings.flatMap((r) => r.changes.map((c) => [slug(c.name), c] as const)));
    let latest = last;
    const commit = (next: Latest, reading: Reading) => {
      latest = next;
      readings.push(reading);
      reading.changes.forEach((c) => state.set(slug(c.name), c));
      return reading;
    };
    return {
      latest: () => latest,
      readings: () => readings,
      due: (now) => latest === null || now.getTime() - Date.parse(latest.at) >= READ_EVERY_MS,
      record: (leaders, now) => {
        if (!leaders.length) return errAsync("the leaderboard reading is empty");
        const at = now.toISOString();
        const changes = leaders.filter((l) => !sameRecord(state.get(slug(l.name)), l)).map(({ rank: _rank, ...c }) => c);
        const next: Latest = { at, leaders };
        const write = appendFile(readingsFile, `${JSON.stringify({ at, changes })}\n`)
          .then(() => writeFile(`${latestFile}.tmp`, JSON.stringify(next)))
          .then(() => rename(`${latestFile}.tmp`, latestFile));
        return ResultAsync.fromPromise(write, (e) => `could not save the leaderboard: ${message(e)}`).map(() => commit(next, { at, changes }));
      },
    };
  };

  return ResultAsync.fromPromise(mkdir(dir, { recursive: true }), message)
    .andThen(() => readOr(readingsFile, ""))
    .andThen(wholeLines)
    .andThen((lines) => Result.combine(lines.map(parseAs(ReadingSchema, readingsFile))))
    .andThen((readings) =>
      readOr(latestFile, "null")
        .andThen(parseAs(LatestSchema.nullable(), latestFile))
        .map((last) => build(readings, last)),
    );
}
