import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createDecipheriv, pbkdf2Sync } from "node:crypto";
import { Result, ResultAsync, ok, err } from "neverthrow";

export type Clearance = { cookie: string; userAgent: string };
/** `keychain`: the person (or macOS) refused the Keychain read. `clearance`: Chrome has no usable cookie. */
export type ClearanceError = { kind: "keychain" | "clearance"; detail: string };
export type ReadClearance = () => ResultAsync<Clearance, ClearanceError>;

const CHROME_APP = "/Applications/Google Chrome.app";
const CHROME_DATA = join(homedir(), "Library/Application Support/Google/Chrome");
const HASHED_HOST_FROM_VERSION = 24;
const run = (cmd: string, args: string[]) =>
  ResultAsync.fromPromise(promisify(execFile)(cmd, args).then((r) => r.stdout.trim()), (e) => `${cmd} failed: ${e instanceof Error ? e.message : e}`);

export function decryptCookie(encrypted: Uint8Array, keychainSecret: string, dbVersion: number): Result<string, string> {
  const buf = Buffer.from(encrypted);
  if (buf.subarray(0, 3).toString() !== "v10") return err("cookie is not in Chrome's v10 macOS format");
  const key = pbkdf2Sync(keychainSecret, "saltysalt", 1003, 16, "sha1");
  return Result.fromThrowable(
    () => {
      const d = createDecipheriv("aes-128-cbc", key, Buffer.alloc(16, " "));
      const plain = Buffer.concat([d.update(buf.subarray(3)), d.final()]);
      return (dbVersion >= HASHED_HOST_FROM_VERSION ? plain.subarray(32) : plain).toString("utf8");
    },
    () => "could not decrypt the cookie with Chrome's Keychain key",
  )();
}

export type Row = { encrypted_value: Uint8Array; creation_utc: bigint; version: number };

function newestRow(dbFile: string): Result<Row | null, string> {
  return Result.fromThrowable(
    () => {
      const db = new DatabaseSync(dbFile, { readOnly: true });
      const version = Number((db.prepare("select value from meta where key = 'version'").get() as { value: string }).value);
      const stmt = db.prepare("select encrypted_value, creation_utc from cookies where host_key = '.poxnora.com' and name = 'cf_clearance' order by creation_utc desc limit 1");
      stmt.setReadBigInts(true);
      const row = stmt.get() as Omit<Row, "version"> | undefined;
      db.close();
      return row ? { ...row, version } : null;
    },
    (e) => `could not read ${dbFile}: ${e instanceof Error ? e.message : e}`,
  )();
}

function newestAcrossProfiles(): ResultAsync<Row, string> {
  return ResultAsync.fromPromise(readdir(CHROME_DATA), () => `Chrome data folder not found at ${CHROME_DATA}`).andThen((dirs) => {
    const profiles = dirs.filter((d) => d === "Default" || d.startsWith("Profile "));
    return ResultAsync.fromPromise(mkdtemp(join(tmpdir(), "pox-cookies-")), String).andThen((tmp) => {
      const rows = profiles.map((p, i) =>
        ResultAsync.fromPromise(copyFile(join(CHROME_DATA, p, "Cookies"), join(tmp, `${i}.db`)).then(() => true, () => false), String).andThen((copied) =>
          copied ? newestRow(join(tmp, `${i}.db`)) : ok(null),
        ),
      );
      const best = ResultAsync.combine(rows).andThen((found) => {
        const row = found.filter((r): r is Row => r !== null).sort((a, b) => (b.creation_utc > a.creation_utc ? 1 : b.creation_utc < a.creation_utc ? -1 : 0))[0];
        return row ? ok(row) : err("no poxnora.com Cloudflare cookie in any Chrome profile; open www.poxnora.com in Chrome once");
      });
      return new ResultAsync<Row, string>(Promise.resolve(best).then(async (r) => (await rm(tmp, { recursive: true, force: true }).catch(() => undefined), r)));
    });
  });
}

/**
 * Cloudflare ties its cookie to the browser version that earned it, so this must be the version that is running. Chrome
 * updates itself on disk and goes on running the old version until it is restarted, for days if need be, so the app's
 * own Info.plist can be ahead. Chrome writes "Last Version" each time it starts.
 */
export function chromeUserAgent(dataDir = CHROME_DATA): ResultAsync<string, string> {
  const onDisk = () => run("plutil", ["-extract", "CFBundleShortVersionString", "raw", `${CHROME_APP}/Contents/Info.plist`]);
  return ResultAsync.fromPromise(readFile(join(dataDir, "Last Version"), "utf8"), String)
    .andThen((v) => (/^\d+\./.test(v) ? ok(v) : err("unreadable version")))
    .orElse(onDisk)
    .map((v) => `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${v.split(".")[0]}.0.0.0 Safari/537.36`,
  );
}

type Sources = {
  row: () => ResultAsync<Row, string>;
  secret: () => ResultAsync<string, string>;
  userAgent: () => ResultAsync<string, string>;
};

export const chrome: Sources = {
  row: newestAcrossProfiles,
  secret: () => run("security", ["find-generic-password", "-w", "-s", "Chrome Safe Storage"]),
  userAgent: () => chromeUserAgent(),
};

const KEYCHAIN_REFUSED = "macOS did not allow reading Chrome's cookie key; restart the worker and choose Allow";

/**
 * Reads Chrome's Cloudflare cookie as often as it is called, but asks the Keychain at most once.
 *
 * Reading the Keychain opens a macOS password window, and the secret never changes while Chrome is installed, so the
 * first answer is kept for the life of the process. A refusal is kept too: asking again would reopen the window on
 * every poll. The cookie itself does change, and reading it opens nothing, so it is read fresh each time.
 */
export function createClearanceReader(from: Sources = chrome): ReadClearance {
  const clearanceErr = (detail: string): ClearanceError => ({ kind: "clearance", detail });
  let asked: ResultAsync<string, ClearanceError> | null = null;
  const secret = () => (asked ??= from.secret().mapErr((): ClearanceError => ({ kind: "keychain", detail: KEYCHAIN_REFUSED })));
  return () =>
    ResultAsync.combine([from.row(), from.userAgent()])
      .mapErr(clearanceErr)
      .andThen(([row, userAgent]) =>
        secret().andThen((key) =>
          decryptCookie(row.encrypted_value, key, row.version).mapErr(clearanceErr).map((value) => ({ cookie: `cf_clearance=${value}`, userAgent })),
        ),
      );
}
