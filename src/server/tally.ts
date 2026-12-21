import { slug, type Match } from "../domain.ts";

export type Tally = { games: number; wins: number };

export const won = (m: Match, name: string) => m.winners.some((w) => slug(w) === slug(name));
export const opponentsOf = (m: Match, name: string) => (won(m, name) ? m.losers : m.winners);

/** Games and wins under each key, most games first. A match counts once under every key it has. */
export function tally<K>(matches: Match[], name: string, keysOf: (m: Match) => readonly K[]): [K, Tally][] {
  const counts = new Map<K, Tally>();
  for (const m of matches)
    for (const k of keysOf(m)) {
      const c = counts.get(k) ?? { games: 0, wins: 0 };
      counts.set(k, { games: c.games + 1, wins: c.wins + (won(m, name) ? 1 : 0) });
    }
  return [...counts.entries()].sort((a, b) => b[1].games - a[1].games);
}

/** The same, for a fixed list of labels kept in their own order. Labels without games are left out. */
export function tallyIn<K extends string>(labels: readonly K[], matches: Match[], name: string, labelOf: (m: Match) => K | null) {
  const counts = new Map(tally(matches, name, (m) => [labelOf(m)].filter((k) => k !== null)));
  return labels.flatMap((label) => { const c = counts.get(label); return c ? [{ label, ...c }] : []; });
}
