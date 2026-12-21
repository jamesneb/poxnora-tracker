import { FACTIONS, slug, type Faction, type LoggedGame, type Match, type Rune, type SeenMatch } from "../domain.ts";
import { runeStats, type Group, type RuneStats } from "./runes.ts";
import { involving, recordedAs, runningAt, spansOf, startOf } from "./spans.ts";
import { tally, type Tally } from "./tally.ts";

/** A player's games from the game's log, and the factions somebody has set for a deck. */
export type Book = { games: LoggedGame[]; factions: Record<string, Faction[]> };
/** What was played in one match, as far as it is known. `theirs` comes only from the game's connection. */
export type Played = { deck?: string; mine?: Faction[]; theirs?: Faction[]; groups?: Group[] };
/** Where a deck's factions come from: read from the game, set on the page, or guessed from its name. `runes` are as last played. */
export type DeckRow = { deck: string; factions: Faction[]; source: "game" | "set" | "guess"; runes: Rune[] } & Tally;
type FactionRow = { label: string } & Tally;
export type FactionStats = { since: string | null; decks: DeckRow[]; played: FactionRow[]; faced: FactionRow[]; matchups: ({ mine: string; theirs: string } & Tally)[]; choices: readonly Faction[]; runes: RuneStats };

const SHORT: Record<string, Faction> = {
  FS: "Forglar Swamp", FW: "Forsaken Wastes", IS: "Ironfist Stronghold", KF: "K'thir Forest",
  ST: "Savage Tundra", SP: "Shattered Peaks", SL: "Sundered Lands", UD: "Underdepths",
};

/** Players often put the faction's initials in a deck's name, such as "KF Archers" or "FS/UD". Only capitals count. */
export const guessFactions = (deck: string): Faction[] =>
  [...new Set(deck.match(/\b[A-Z]{2}\b/g)?.flatMap((s) => SHORT[s] ?? []) ?? [])].slice(0, 2);

/** What `name` and their opponents played in each match, by match key. */
export function playedIn(matches: Match[], name: string, book: Book, seen: readonly SeenMatch[]): Map<string, Played> {
  const games = spansOf(book.games);
  const mine = spansOf(involving(seen, name));
  const earliest = startOf([...games, ...mine]);
  const out = new Map<string, Played>();
  for (const m of matches) {
    if (Date.parse(`${m.playedAt}Z`) < earliest) continue;
    const deck = runningAt(games, m)?.deck;
    const match = recordedAs(mine, m);
    const sides = match && (match.winners.some((p) => slug(p.name) === slug(name)) ? [match.winners, match.losers] : [match.losers, match.winners]);
    const me = sides?.[0].find((p) => slug(p.name) === slug(name))?.factions;
    const theirs = sides && [...new Set(sides[1].flatMap((p) => p.factions))];
    if (deck !== undefined || match) out.set(m.key, { deck, mine: me?.length ? me : undefined, theirs: theirs?.length ? theirs : undefined, groups: sides?.flat() });
  }
  return out;
}

/** Fills in `mine` from the deck wherever the game's connection did not say, and lists each deck with its factions. */
export function factionStats(matches: Match[], name: string, book: Book, played: Map<string, Played>): { stats: FactionStats; played: Map<string, Played> } {
  const read = new Map([...played.values()].flatMap((p) => (p.deck !== undefined && p.mine ? [[p.deck, p.mine] as const] : [])));
  const factionsOf = (deck: string): Pick<DeckRow, "factions" | "source"> => {
    const known = read.get(deck);
    if (known) return { factions: known, source: "game" };
    return Object.hasOwn(book.factions, deck) ? { factions: book.factions[deck], source: "set" } : { factions: guessFactions(deck), source: "guess" };
  };
  const runesOf = (deck: string) => {
    const last = matches.find((m) => played.get(m.key)?.deck === deck && played.get(m.key)?.groups);
    return (last && played.get(last.key)?.groups?.find((g) => slug(g.name) === slug(name))?.runes) ?? [];
  };
  const full = new Map([...played].map(([key, p]) => [key, { ...p, mine: p.mine ?? (p.deck === undefined ? undefined : factionsOf(p.deck).factions) }]));
  const rows = (labels: (p: Played) => readonly string[]): FactionRow[] =>
    tally(matches, name, (m) => labels(full.get(m.key) ?? {})).map(([label, c]) => ({ label, ...c }));
  const known = matches.filter((m) => full.has(m.key)).map((m) => m.playedAt).sort();
  return {
    played: full,
    stats: {
      since: known[0] ?? null,
      decks: rows((p) => (p.deck === undefined ? [] : [p.deck])).map(({ label, ...c }) => ({ deck: label, ...factionsOf(label), runes: runesOf(label), ...c })),
      played: rows((p) => p.mine ?? []),
      faced: rows((p) => p.theirs ?? []),
      matchups: rows((p) => (p.mine ?? []).flatMap((a) => (p.theirs ?? []).map((b) => `${a}|${b}`))).map(({ label, ...c }) => {
        const [mine, theirs] = label.split("|");
        return { mine, theirs, ...c };
      }),
      choices: FACTIONS,
      runes: runeStats(matches, name, (m) => played.get(m.key)?.groups ?? []),
    },
  };
}
