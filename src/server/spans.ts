import { slug, type Match, type SeenMatch } from "../domain.ts";

/** The clock here and the site's can differ a little, and the site may file a match just after the lobby is back. */
const SLACK_MS = 90_000;

export type Span<T> = { item: T; start: number; end: number };
export const spansOf = <T extends { startedAt: string; endedAt: string }>(items: readonly T[]): Span<T>[] =>
  items.map((item) => ({ item, start: Date.parse(item.startedAt), end: Date.parse(item.endedAt) }));

/** The one that was running when the match ended, which is the time the site gives; failing that, the nearest within the slack. */
export function runningAt<T>(spans: Span<T>[], m: Match): T | undefined {
  const t = Date.parse(`${m.playedAt}Z`);
  const near = spans.map((s) => ({ item: s.item, off: Math.max(s.start - t, t - s.end, 0) })).sort((a, b) => a.off - b.off)[0];
  return near && near.off <= SLACK_MS ? near.item : undefined;
}

export const startOf = (spans: Span<unknown>[]) => Math.min(...spans.map((s) => s.start)) - SLACK_MS;

const sameNames = (a: string[], b: { name: string }[]) => a.map(slug).sort().join("|") === b.map((p) => slug(p.name)).sort().join("|");
export const involving = (seen: readonly SeenMatch[], name: string) =>
  seen.filter((s) => [...s.winners, ...s.losers].some((p) => slug(p.name) === slug(name)));

/** The recorded match that a site match is, going by players, result and time. */
export const recordedAs = (spans: Span<SeenMatch>[], m: Match) =>
  runningAt(spans.filter(({ item }) => sameNames(m.winners, item.winners) && sameNames(m.losers, item.losers)), m);
