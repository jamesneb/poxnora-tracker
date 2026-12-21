import { slug, type Match, type Rune, type SeenMatch } from "../domain.ts";
import { won, type Tally } from "./tally.ts";

export type Group = SeenMatch["winners"][number];
export type RuneRow = Pick<Rune, "kind" | "name"> & Tally;
export type RuneStats = { mine: RuneRow[]; theirs: RuneRow[] };

const keyOf = (r: Rune) => `${r.kind}.${r.id}`;

/** Games in which a rune was seen, however many copies of it there were. */
function count(matches: Match[], name: string, runesOf: (m: Match) => Rune[]): RuneRow[] {
  const rows = new Map<string, RuneRow>();
  for (const m of matches)
    for (const [key, r] of new Map(runesOf(m).map((r) => [keyOf(r), r]))) {
      const row = rows.get(key) ?? { kind: r.kind, name: r.name, games: 0, wins: 0 };
      rows.set(key, { ...row, games: row.games + 1, wins: row.wins + (won(m, name) ? 1 : 0) });
    }
  return [...rows.values()].sort((a, b) => b.games - a.games || a.name.localeCompare(b.name));
}

export function runeStats(matches: Match[], name: string, groupsOf: (m: Match) => Group[]): RuneStats {
  const isMe = (g: Group) => slug(g.name) === slug(name);
  const sideOf = (m: Match) => (won(m, name) ? m.winners : m.losers).map(slug);
  return {
    mine: count(matches, name, (m) => groupsOf(m).filter(isMe).flatMap((g) => g.runes)),
    theirs: count(matches, name, (m) => groupsOf(m).filter((g) => !sideOf(m).includes(slug(g.name))).flatMap((g) => g.runes)),
  };
}
