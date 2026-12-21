import type { ResultAsync } from "neverthrow";
import { z } from "zod";
import { SeenMatchSchema, slug, type SeenMatch } from "../domain.ts";
import { openFolder } from "./folder.ts";

export type SeenStore = { all: () => readonly SeenMatch[]; record: (m: SeenMatch[]) => ResultAsync<{ matches: SeenMatch[] }, string> };

const FILE = "matches";
const keyOf = (m: SeenMatch) => [m.startedAt, ...[...m.winners, ...m.losers].map((p) => slug(p.name)).sort()].join("|");

/** Every match read from the game's own connection, oldest first. One file: they belong to both players. */
export function openSeen(dir: string): ResultAsync<SeenStore, string> {
  return openFolder(dir, z.object({ matches: z.array(SeenMatchSchema) })).map(({ loaded, write }) => {
    let matches = loaded.flatMap((f) => f.matches);
    return {
      all: () => matches,
      record: (incoming) => {
        const byKey = new Map([...matches, ...incoming].map((m) => [keyOf(m), m]));
        matches = [...byKey.values()].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
        return write(FILE, { matches });
      },
    };
  });
}
