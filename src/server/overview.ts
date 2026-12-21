import { slug, type Leader, type Match, type PlayerRecord } from "../domain.ts";
import { bucketFor, dayOf, rangeStart, series, type Bucket, type Point, type Range } from "./buckets.ts";
import type { Latest, Reading } from "./leaderboard.ts";
import { computeTrends } from "./trends.ts";

const MAX_MAPS = 12;

export type PlayerRow = Leader & { games: number; ratingDelta: number };
export type MapCount = { map: string; matches: number };
export type Overview = {
  range: Range;
  bucket: Bucket;
  /** When the leaderboard was last read, and when hourly readings began. Trends cannot reach back before that. */
  readAt: string | null;
  trackedSince: string | null;
  readings: number;
  totals: { players: number; active: number; matches: number };
  activity: Point[];
  /** Maps are only in match histories, so they cover the players somebody has looked up. */
  maps: { from: string[]; matches: number; top: MapCount[] };
  players: PlayerRow[];
};
export type Sources = { latest: Latest | null; readings: readonly Reading[]; records: PlayerRecord[] };

/** A match found in both players' histories is counted once. */
function countMaps(records: PlayerRecord[], from: string | null): Overview["maps"] {
  const inRange = (m: Match) => from === null || m.playedAt >= from;
  const histories = records.filter((r) => r.matches.length);
  const unique = new Map(histories.flatMap((r) => r.matches.filter(inRange).map((m) => [m.key, m.map] as const)));
  const counts = new Map<string, number>();
  unique.forEach((map) => counts.set(map, (counts.get(map) ?? 0) + 1));
  const ranked = [...counts].map(([map, matches]) => ({ map, matches })).sort((a, b) => b.matches - a.matches);
  const other = ranked.slice(MAX_MAPS).reduce((sum, m) => sum + m.matches, 0);
  return {
    from: histories.map((r) => r.name),
    matches: unique.size,
    top: other ? [...ranked.slice(0, MAX_MAPS), { map: "Other maps", matches: other }] : ranked,
  };
}

export function computeOverview({ latest, readings, records }: Sources, range: Range, now: Date): Overview {
  const from = rangeStart(range, now);
  const trends = computeTrends(readings, from);
  const trackedSince = readings[0]?.at ?? null;
  const today = dayOf(now.toISOString());
  const first = [from, trackedSince].filter((d) => d !== null).sort().at(-1);
  const firstDay = first ? dayOf(first) : today;
  const bucket = bucketFor(firstDay, today);
  return {
    range,
    bucket,
    readAt: latest?.at ?? null,
    trackedSince,
    readings: readings.length,
    totals: {
      players: latest?.leaders.length ?? 0,
      active: [...trends.byPlayer.values()].filter((t) => t.games > 0).length,
      matches: trends.matches.reduce((sum, m) => sum + m.n, 0),
    },
    activity: series(trends.matches, firstDay, today, bucket),
    maps: countMaps(records, from),
    players: (latest?.leaders ?? []).map((l) => ({ ...l, ...(trends.byPlayer.get(slug(l.name)) ?? { games: 0, ratingDelta: 0 }) })),
  };
}
