import { readFile } from "node:fs/promises";
import { ResultAsync } from "neverthrow";
import type { Rune, SeenMatch } from "../domain.ts";
import { gameDataFile } from "./game-files.ts";

const ENTRY = /(champion|spell|relic|equipment)\.name\.(\d+)=([^\r\n]+)/g;

export type RuneNames = Map<string, string>;
const keyOf = (r: Pick<Rune, "kind" | "id">) => `${r.kind}.${r.id}`;

/** The game keeps its English text as `champion.name.703=Imp Alchemist` lines inside one of its data files. */
export const namesIn = (data: string): RuneNames => new Map([...data.matchAll(ENTRY)].map(([, kind, id, name]) => [`${kind}.${id}`, name.trim().slice(0, 100)]));
export const readRuneNames = (): ResultAsync<RuneNames, string> =>
  gameDataFile().andThen((file) => ResultAsync.fromPromise(readFile(file, "utf8"), (e) => (e instanceof Error ? e.message : String(e))))
    .mapErr((e) => `rune names not found, so runes will show as numbers: ${e}`).map(namesIn);

export function withRuneNames(m: SeenMatch, names: RuneNames): SeenMatch {
  const side = (players: SeenMatch["winners"]) => players.map((p) => ({ ...p, runes: p.runes.map((r) => ({ ...r, name: names.get(keyOf(r)) ?? r.name })) }));
  return { ...m, winners: side(m.winners), losers: side(m.losers) };
}
