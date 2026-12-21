import { ResultAsync, errAsync } from "neverthrow";
import { z } from "zod";
import { FactionSchema, LoggedGameSchema, slug, type DeckLabel, type LoggedGames } from "../domain.ts";
import type { Book } from "./decks.ts";
import { openFolder } from "./folder.ts";

const BookSchema = z.object({ player: z.string(), games: z.array(LoggedGameSchema), factions: z.record(z.string(), z.array(FactionSchema)) });
type Saved = z.infer<typeof BookSchema>;

export type DeckStore = {
  get: (player: string) => Book;
  /** Adds games to those already kept. The game only keeps its last two logs, so nothing is dropped for being absent. */
  record: (g: LoggedGames) => ResultAsync<Book, string>;
  label: (player: string, l: DeckLabel) => ResultAsync<Book, string>;
};

export function openDecks(dir: string): ResultAsync<DeckStore, string> {
  return openFolder(dir, BookSchema).map(({ loaded, write }) => {
    const books = new Map(loaded.map((b) => [slug(b.player), b]));
    const get = (player: string): Saved => books.get(slug(player)) ?? { player, games: [], factions: {} };
    const save = (b: Saved) => {
      books.set(slug(b.player), b);
      return write(slug(b.player), b);
    };
    return {
      get,
      record: ({ player, games }) => {
        const known = get(player);
        const byStart = new Map([...known.games, ...games].map((g) => [g.startedAt, g]));
        return save({ ...known, games: [...byStart.values()].sort((a, b) => a.startedAt.localeCompare(b.startedAt)) });
      },
      label: (player, { deck, factions }) => {
        const known = get(player);
        if (!known.games.some((g) => g.deck === deck)) return errAsync(`${player} has no logged games with the deck ${deck}`);
        return save({ ...known, factions: { ...known.factions, [deck]: [...new Set(factions)] } });
      },
    };
  });
}
