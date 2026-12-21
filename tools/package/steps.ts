import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, copyFile, cp, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { errAsync, okAsync, ResultAsync } from "neverthrow";

export const NODE = "v22.22.2";
export const NAME = "Pox Nora Tracker";
export const ROOT = fileURLToPath(new URL("../..", import.meta.url));
export const DIST = `${ROOT}dist`;
export const CACHE = `${DIST}/cache`;
export const STAGE = `${DIST}/stage`;

export const step = (what: string) => console.log(`- ${what}`);
export const fail = (what: string) => (e: unknown) => `${what}: ${e instanceof Error ? e.message : String(e)}`;
export const run = (file: string, args: string[], cwd = ROOT) =>
  ResultAsync.fromPromise(new Promise<string>((done, no) => execFile(file, args, { cwd, maxBuffer: 1 << 26 }, (e, out, err) => (e ? no(new Error(`${e.message}\n${err}`)) : done(out)))), fail(`${file} ${args[0] ?? ""}`));
export const sequence = <T>(items: readonly T[], each: (t: T) => ResultAsync<unknown, string>): ResultAsync<void, string> =>
  items.reduce<ResultAsync<void, string>>((chain, t) => chain.andThen(() => each(t).map(() => undefined)), okAsync(undefined));
export const copy = (from: string, to: string, mode?: number) =>
  ResultAsync.fromPromise(mkdir(dirname(to), { recursive: true }).then(() => copyFile(from, to)).then(() => (mode ? chmod(to, mode) : undefined)), fail(`copy ${from}`));
export const copyTree = (from: string, to: string) =>
  ResultAsync.fromPromise(cp(from, to, { recursive: true, filter: (f) => !f.endsWith(".DS_Store") }), fail(`copy ${from}`));

const exists = (path: string) => ResultAsync.fromPromise(stat(path), () => false).map(() => true).orElse(() => okAsync(false));

function download(url: string, to: string): ResultAsync<void, string> {
  return exists(to).andThen((have) => have ? okAsync(undefined) : ResultAsync.fromPromise(
    fetch(url).then(async (r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); await writeFile(to, Buffer.from(await r.arrayBuffer())); }), fail(`download ${url}`)));
}

const sums = () => download(`https://nodejs.org/dist/${NODE}/SHASUMS256.txt`, `${CACHE}/SHASUMS256-${NODE}.txt`)
  .andThen(() => ResultAsync.fromPromise(readFile(`${CACHE}/SHASUMS256-${NODE}.txt`, "utf8"), fail("read checksums")));

/** Downloads one of Node's official builds and checks it against the checksum nodejs.org publishes. */
export function nodeArchive(file: string): ResultAsync<string, string> {
  const to = `${CACHE}/${file}`;
  return ResultAsync.fromPromise(mkdir(CACHE, { recursive: true }), fail("cache folder"))
    .andThen(sums)
    .andThen((list) => download(`https://nodejs.org/dist/${NODE}/${file}`, to).map(() => list))
    .andThen((list) => ResultAsync.fromPromise(readFile(to), fail(`read ${file}`)).andThen((bytes) => {
      const expected = list.split("\n").find((l) => l.endsWith(`  ${file}`))?.split(" ")[0];
      const actual = createHash("sha256").update(bytes).digest("hex");
      return expected && actual === expected ? okAsync(to) : errAsync(`${file} does not match the checksum nodejs.org publishes; delete ${CACHE} and try again`);
    }));
}

/** The tracker's own code and the libraries it runs with, without the ones only needed to develop it. */
export function stageApp(): ResultAsync<string, string> {
  const app = `${STAGE}/app`;
  return sequence(["src", "public", "package.json"], (part) => copyTree(`${ROOT}${part}`, `${app}/${part}`))
    .andThen(() => run("/usr/bin/env", ["npm", "ls", "--omit=dev", "--all", "--parseable"]))
    .andThen((out) => sequence(out.split("\n").map((p) => p.trim()).filter((p) => p.startsWith(`${ROOT}node_modules/`)),
      (p) => copyTree(p, `${app}/${p.slice(ROOT.length)}`)))
    .map(() => app);
}
