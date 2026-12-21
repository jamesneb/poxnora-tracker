import { matchKey, mergeMatches, type LoggedGame, type Match, type SeenMatch } from "../domain.ts";
import { involving, recordedAs, runningAt, spansOf, startOf } from "./spans.ts";

/** `unlisted` marks a match the site has not given us, so its map and rating change are unknown. */
export type ListedMatch = Match & { unlisted?: true };

const asMatch = (s: SeenMatch): ListedMatch => {
  const m = {
    playedAt: s.endedAt.slice(0, 19), winners: s.winners.map((p) => p.name), losers: s.losers.map((p) => p.name),
    type: `${s.winners.length}v${s.losers.length}`, ranked: false, map: "", ratingChange: null,
    durationMinutes: Math.round((Date.parse(s.endedAt) - Date.parse(s.startedAt)) / 60_000),
  };
  return { key: matchKey(m), ...m, unlisted: true };
};

/** The site's matches plus any recorded from the game that the site has not listed, newest first. */
export function withUnlisted(site: Match[], name: string, seen: readonly SeenMatch[]): ListedMatch[] {
  const spans = spansOf(involving(seen, name));
  const listed = new Set(site.filter((m) => Date.parse(`${m.playedAt}Z`) >= startOf(spans)).map((m) => recordedAs(spans, m)));
  const missing = spans.map((s) => s.item).filter((s) => !listed.has(s));
  return missing.length ? mergeMatches(site, missing.map(asMatch)) : site;
}

/** How many games the log shows since the site's newest match whose result is still unknown. `all` is newest first. */
export function gamesWaiting(all: ListedMatch[], games: LoggedGame[]): number {
  const newest = all.find((m) => !m.unlisted)?.playedAt ?? "";
  const spans = spansOf(games.filter((g) => g.startedAt.slice(0, 19) > newest));
  const known = new Set(all.filter((m) => m.unlisted).map((m) => runningAt(spans, m)));
  return spans.filter((s) => !known.has(s.item)).length;
}
