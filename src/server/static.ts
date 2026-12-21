import { readdir, readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { ResultAsync } from "neverthrow";

export type Page = { type: string; body: string };
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
};
const INDEX = "/index.html";
const MATCH_PAGE = "/match.html";
const fileFor = (path: string) => (path === "/" || path.startsWith("/p/") ? INDEX : path === "/m" || path.startsWith("/m/") ? MATCH_PAGE : path);

/**
 * Finds the file for a web path among those in `public/`, listed once at startup. Matching against that list means a
 * new script is served without being registered here, and no path can reach outside the folder.
 */
export function openPublic(dir: string): ResultAsync<(path: string) => ResultAsync<Page, string> | null, string> {
  return ResultAsync.fromPromise(readdir(dir), String).map((names) => {
    const files = new Map<string, string>(names.filter((n) => TYPES[extname(n)]).map((n) => [`/${n}`, n] as const));
    return (path) => {
      const name = files.get(fileFor(path));
      return name ? ResultAsync.fromPromise(readFile(join(dir, name), "utf8"), String).map((body) => ({ type: TYPES[extname(name)], body })) : null;
    };
  });
}
