import { slug, type PlayerRecord, type SeenMatch } from "../domain.ts";
import { rangeStart, type Range } from "./buckets.ts";
import { factionStats, playedIn, type Book, type FactionStats, type Played } from "./decks.ts";
import { habits, type Habits } from "./habits.ts";
import type { Latest } from "./leaderboard.ts";
import { playerStats, type PlayerStats } from "./player-stats.ts";
import { gamesWaiting, withUnlisted, type ListedMatch } from "./unlisted.ts";

export type PlayerSources = { record: PlayerRecord; book: Book; seen: readonly SeenMatch[]; latest: Latest | null };
export type PlayerPage = {
  player: Omit<PlayerRecord, "matches"> & { matchesTotal: number };
  stats: PlayerStats & { habits: Habits; factions: FactionStats; waiting: number };
  matches: (ListedMatch & Played)[];
};

/** Everything a player's page shows for one range. */
export function playerPage({ record, book, seen, latest }: PlayerSources, range: Range, now: Date): PlayerPage {
  const { matches: site, ...player } = record;
  const all = withUnlisted(site, record.name, seen);
  const { stats, matches } = playerStats({ ...record, matches: all }, range, now);
  const factions = factionStats(matches, record.name, book, playedIn(matches, record.name, book, seen));
  const ratings = new Map((latest?.leaders ?? []).flatMap((l) => (l.rating === null ? [] : [[slug(l.name), l.rating] as const])));
  return {
    player: { ...player, matchesTotal: site.length },
    stats: { ...stats, habits: habits(all, record.name, rangeStart(range, now), ratings), factions: factions.stats, waiting: gamesWaiting(all, book.games) },
    matches: matches.map((m) => ({ ...m, ...factions.played.get(m.key) })),
  };
}
