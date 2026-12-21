import { slug } from "../domain.ts";
import { dayOf, type DayCount } from "./buckets.ts";
import type { Change, Reading } from "./leaderboard.ts";

export type PlayerTrend = { games: number; ratingDelta: number };
export type Trends = { matches: DayCount[]; byPlayer: Map<string, PlayerTrend> };

const gain = (now: number, before: number) => Math.max(0, now - before);

/**
 * What changed between hourly leaderboard readings, from `from` onwards.
 *
 * Every league match adds one win to one player, so new wins across the board count matches without double counting.
 * A player's first appearance only sets their starting point: the career they arrive with was not played in this hour.
 */
export function computeTrends(readings: readonly Reading[], from: string | null): Trends {
  const seen = new Map<string, Change>();
  const byPlayer = new Map<string, PlayerTrend>();
  const matches: DayCount[] = [];
  for (const { at, changes } of readings) {
    const counted = from === null || at >= from;
    let wins = 0;
    for (const c of changes) {
      const key = slug(c.name);
      const before = seen.get(key);
      seen.set(key, c);
      if (!before || !counted) continue;
      const won = gain(c.wins, before.wins);
      const t = byPlayer.get(key) ?? { games: 0, ratingDelta: 0 };
      t.games += won + gain(c.losses, before.losses);
      if (c.rating !== null && before.rating !== null) t.ratingDelta += c.rating - before.rating;
      byPlayer.set(key, t);
      wins += won;
    }
    if (counted) matches.push({ day: dayOf(at), n: wins });
  }
  return { matches, byPlayer };
}
