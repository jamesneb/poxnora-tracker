import { readFile } from "node:fs/promises";
import { ResultAsync } from "neverthrow";
import { gameDataFile } from "./game-files.ts";

const LINE = /([A-Za-z][\w'.-]*\.[\w'.-]+)[ \t]*=[ \t]*([^\r\n\0]+)/g;
const CODE = /\b(?:champion|relic|spell|equipment|ability|effect)\.name\.\d+/g;
const TAG = /<\/?(?:info|message)\b[^>]*>/g;

export type GameText = { word: (code: string) => string; sentence: (key: string, args: string[]) => string };

const spaced = (s: string) => s.replace(/[_.]/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim();
const title = (s: string) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());
const fallback = (key: string) => title(spaced(key.replace(/^(ability|effect|spell)\./, "").replace(/\.(activate|deploy|trigger|start|end)$/, "")));

export function gameText(data: string): GameText {
  const words = new Map([...data.matchAll(LINE)].map(([, key, value]) => [key, value.trim()]));
  const word = (code: string) => words.get(code) ?? code;
  const plain = (s: string) => s.replace(TAG, "").replace(CODE, word).replace(/\s+/g, " ").trim();
  return {
    word: (code) => plain(word(code)),
    sentence: (key, args) => {
      const known = words.get(key);
      if (known) return plain(known.replace(/\{(\d+)\}/g, (_, n) => args[Number(n)] ?? ""));
      return plain(`${fallback(key)}${args.length ? `: ${args.join(", ")}` : ""}`);
    },
  };
}

export const readGameText = (): ResultAsync<GameText, string> =>
  gameDataFile().andThen((file) => ResultAsync.fromPromise(readFile(file, "latin1"), (e) => (e instanceof Error ? e.message : String(e))))
    .mapErr((e) => `game text not found, so names will show as codes: ${e}`).map(gameText);
