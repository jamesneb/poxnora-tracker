import { z } from "zod";

/** The site gives a few matches lengths of decades. No match lasts a day, so those are treated as not recorded. */
const MAX_MATCH_MINUTES = 24 * 60;

export const MatchSchema = z.object({
  key: z.string(),
  playedAt: z.string(),
  winners: z.array(z.string()),
  losers: z.array(z.string()),
  type: z.string(),
  ranked: z.boolean(),
  map: z.string(),
  ratingChange: z.number().nullable(),
  durationMinutes: z.number().nullable().transform((n) => (n !== null && n > MAX_MATCH_MINUTES ? null : n)),
});
export type Match = z.infer<typeof MatchSchema>;

export const PlayerStateSchema = z.enum(["queued", "syncing", "ready", "not-found"]);
export type PlayerState = z.infer<typeof PlayerStateSchema>;

export const PlayerRecordSchema = z.object({
  name: z.string(),
  accountId: z.number().int().nullable(),
  state: PlayerStateSchema,
  matches: z.array(MatchSchema),
  complete: z.boolean(),
  syncedAt: z.string().nullable(),
  requestedAt: z.string().nullable(),
  rating: z.number().int().nullable().default(null),
  rank: z.number().int().nullable().default(null),
  league: z.string().nullable().default(null),
});
export type PlayerRecord = z.infer<typeof PlayerRecordSchema>;

export const SyncUpdateSchema = PlayerRecordSchema.pick({
  name: true, accountId: true, state: true, matches: true, complete: true, rating: true, rank: true, league: true,
});
export type SyncUpdate = z.infer<typeof SyncUpdateSchema>;

export const WorkerHealthSchema = z.object({
  state: z.enum(["ok", "needs-chrome-visit", "needs-keychain", "login-failed", "site-error"]),
  detail: z.string(),
});
export type WorkerHealth = z.infer<typeof WorkerHealthSchema>;

export const RecorderStatusSchema = z.object({ state: z.enum(["waiting", "listening", "joined-late", "cannot-listen"]), detail: z.string() });
export type RecorderStatus = z.infer<typeof RecorderStatusSchema>;

/** One row of the site's solo leaderboard. `wins` and `losses` are career totals; `rating` is null during placement. */
export const LeaderSchema = z.object({
  rank: z.number().int(),
  name: z.string().min(1),
  rating: z.number().int().nullable(),
  wins: z.number().int(),
  losses: z.number().int(),
});
export type Leader = z.infer<typeof LeaderSchema>;
export const LeaderboardSchema = z.object({ leaders: z.array(LeaderSchema).min(1).max(20_000) });

export const FACTIONS = [
  "Forglar Swamp", "Forsaken Wastes", "Ironfist Stronghold", "K'thir Forest", "Savage Tundra", "Shattered Peaks", "Sundered Lands", "Underdepths",
] as const;
export const FactionSchema = z.enum(FACTIONS);
export type Faction = z.infer<typeof FactionSchema>;
const DeckName = z.string().min(1).max(100);

/** A game as the Pox Nora client logged it. The site never says which deck was played, so this is the only source. */
export const LoggedGameSchema = z.object({ deck: DeckName, startedAt: z.iso.datetime(), endedAt: z.iso.datetime() });
export type LoggedGame = z.infer<typeof LoggedGameSchema>;
export const LoggedGamesSchema = z.object({ player: z.string().min(1).max(100), games: z.array(LoggedGameSchema).max(5000) });
export type LoggedGames = z.infer<typeof LoggedGamesSchema>;

/** Which factions a deck is built from: one, or two for a split deck. */
export const DeckLabelSchema = z.object({ deck: DeckName, factions: z.array(FactionSchema).max(2) });
export type DeckLabel = z.infer<typeof DeckLabelSchema>;

/** `id` is the game's own number for the rune within its kind. A battlegroup with two copies lists it twice. */
export const RuneSchema = z.object({ kind: z.enum(["champion", "relic", "spell", "equipment"]), id: z.number().int(), name: z.string().max(100) });
export type Rune = z.infer<typeof RuneSchema>;

/** A finished match as the game server described it to the client. Unlike the site, it says what both sides played. */
const SeenPlayerSchema = z.object({ name: z.string().min(1).max(100), factions: z.array(FactionSchema).max(2), runes: z.array(RuneSchema).max(200).default([]) });
export const SeenMatchSchema = z.object({
  startedAt: z.iso.datetime(), endedAt: z.iso.datetime(), winners: z.array(SeenPlayerSchema).min(1).max(4), losers: z.array(SeenPlayerSchema).min(1).max(4),
});
export type SeenMatch = z.infer<typeof SeenMatchSchema>;
export const SeenMatchesSchema = z.object({ matches: z.array(SeenMatchSchema).max(5000) });

/** What the server wants fetched next. */
export const WorkSchema = z.object({ players: z.array(PlayerRecordSchema), leaderboardDue: z.boolean() });
export type Work = z.infer<typeof WorkSchema>;

export const PLAYER_NAME = /^[A-Za-z0-9_.\- ]{1,32}$/;
export const slug = (name: string) => name.trim().toLowerCase();

export const matchKey = (m: Omit<Match, "key">) =>
  [m.playedAt, m.winners.join(","), m.losers.join(","), m.map].join("|").toLowerCase();

export function mergeMatches(known: Match[], incoming: Match[]): Match[] {
  const byKey = new Map(known.map((m) => [m.key, m]));
  for (const m of incoming) byKey.set(m.key, m);
  return [...byKey.values()].sort((a, b) => (a.playedAt < b.playedAt ? 1 : a.playedAt > b.playedAt ? -1 : 0));
}
