import type { Match, PlayerRecord } from "../domain.ts";
import { bucketFor, bucketStart, dayOf, rangeStart, series, type Bucket, type Range } from "./buckets.ts";
import { opponentsOf, tally, won } from "./tally.ts";

const TOP_MAPS = 12;

export type PlayerStats = {
  range: Range; bucket: Bucket;
  games: number; wins: number; ratingDelta: number;
  /** The highest rating in range, as far back as the curve reaches. */
  peak: { at: string; rating: number } | null;
  last7: { games: number; wins: number };
  activity: { start: string; matches: number }[];
  rating: { at: string; rating: number }[];
  maps: { map: string; games: number; wins: number }[];
  opponents: { name: string; games: number; wins: number }[];
};

/**
 * Rating after each ranked match, oldest first, worked backwards from today's rating.
 *
 * It stops where the matches can no longer explain the rating. Before 2016 the site recorded every change as 0, so those
 * matches are left off rather than drawn as a flat line. A rating cannot be negative, so if the walk gets there, the
 * site must have adjusted the rating outside a match (a season reset, say) and everything older is unknown.
 */
export function ratingCurve(matches: Match[], current: number | null): { at: string; rating: number }[] {
  if (current === null) return [];
  const ranked = matches.filter((m) => m.ranked && m.ratingChange !== null);
  const recorded = ranked.slice(0, ranked.findLastIndex((m) => m.ratingChange !== 0) + 1);
  const out: { at: string; rating: number }[] = [];
  let after = current;
  for (const m of recorded) {
    if (after < 0) break;
    out.push({ at: m.playedAt, rating: after });
    after -= m.ratingChange ?? 0;
  }
  return out.reverse();
}

function lastPerBucket(points: { at: string; rating: number }[], bucket: Bucket) {
  const byBucket = new Map<string, { at: string; rating: number }>();
  for (const p of points) byBucket.set(bucketStart(p.at.slice(0, 10), bucket), { at: bucketStart(p.at.slice(0, 10), bucket), rating: p.rating });
  return [...byBucket.values()];
}

export function playerStats(r: PlayerRecord, range: Range, now: Date): { stats: PlayerStats; matches: Match[] } {
  const from = rangeStart(range, now);
  const matches = from === null ? r.matches : r.matches.filter((m) => m.playedAt >= from);
  const weekAgo = rangeStart("7", now);
  const week = r.matches.filter((m) => weekAgo !== null && m.playedAt >= weekAgo);
  const today = now.toISOString().slice(0, 10);
  const first = from?.slice(0, 10) ?? r.matches.at(-1)?.playedAt.slice(0, 10) ?? today;
  const bucket = bucketFor(first, today);
  const curve = ratingCurve(r.matches, r.rating).filter((p) => from === null || p.at >= from);
  return {
    matches,
    stats: {
      range, bucket,
      games: matches.length,
      wins: matches.filter((m) => won(m, r.name)).length,
      ratingDelta: matches.reduce((s, m) => s + (m.ranked && m.ratingChange !== null ? m.ratingChange : 0), 0),
      peak: curve.reduce<PlayerStats["peak"]>((top, p) => (top && top.rating >= p.rating ? top : p), null),
      last7: { games: week.length, wins: week.filter((m) => won(m, r.name)).length },
      activity: series(matches.map((m) => ({ day: dayOf(m.playedAt), n: 1 })), first, today, bucket),
      rating: bucket === "day" ? curve : lastPerBucket(curve, bucket),
      maps: tally(matches, r.name, (m) => (m.map ? [m.map] : [])).slice(0, TOP_MAPS).map(([map, c]) => ({ map, ...c })),
      opponents: tally(matches, r.name, (m) => opponentsOf(m, r.name)).map(([name, c]) => ({ name, ...c })),
    },
  };
}
