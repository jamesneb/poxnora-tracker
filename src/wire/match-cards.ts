import { MODES, RUNE_KINDS, STATS, KINDS } from "../match/events.ts";
import type { GameText } from "./game-text.ts";
import { all, int, readFields, text, type Fields } from "./protobuf.ts";

type Stat = (typeof STATS)[number];
export type Card = { name: string; code: string; owner: string; kind: (typeof KINDS)[number] | "spell" | "equipment"; stats: Partial<Record<Stat, number>>; size: number };
/** `rank` is the number the game shows after the name, as in Evasive 2; 0 when it has none. */
export type Ability = { name: string; mode: (typeof MODES)[number]; rank: number };
export type Dock = { kind: (typeof RUNE_KINDS)[number]; name: string; cost: number; status: number };

const ACTIVATED = 4, BASIC_ATTACK = 16, ANY_ATTACK = 64;
const UNIT_KINDS = ["champion", "relic", "shrine", "font", "champion", "relic"] as const;

export const nested = (f: Fields, field: number): Fields[] => all(f, field).flatMap((b) => readFields(b).map((x) => [x]).unwrapOr([]));
export const statsIn = (f: Fields, field: number): [Stat, number][] =>
  nested(f, field).flatMap((p) => { const stat = STATS[int(p, 1)]; return stat ? [[stat, int(p, 2)] as [Stat, number]] : []; });

const modeOf = (flags: number): Ability["mode"] =>
  flags & BASIC_ATTACK || (flags & ANY_ATTACK && flags & ACTIVATED) ? "attack" : flags & ACTIVATED ? "active" : "passive";

export function createCards(words: GameText) {
  const cards = new Map<number, Card>();
  const abilities = new Map<number, Ability>();
  const instances = new Map<number, number>();
  const dock = new Map<number, Dock>();

  const describe = (f: Fields, kind: Card["kind"], stats: Card["stats"] = {}, size = 0) =>
    void cards.set(int(f, 2), { owner: text(f, 1), code: text(f, 3), name: words.word(text(f, 3)), kind, stats, size });

  return {
    unit: (f: Fields) => describe(f, UNIT_KINDS[int(f, 7)] ?? "relic", Object.fromEntries(statsIn(f, 8)), int(f, 11)),
    spell: (f: Fields) => describe(f, "spell"),
    equipment: (f: Fields) => describe(f, "equipment"),
    ability: (f: Fields) => void abilities.set(int(f, 7), { name: words.word(text(f, 1)), mode: modeOf(int(f, 14)), rank: int(f, 6) }),
    grant: (f: Fields): Ability[] =>
      nested(f, 2).flatMap((pair) => {
        instances.set(int(pair, 2), int(pair, 1));
        return abilities.get(int(pair, 1)) ?? [];
      }),
    abilityOf: (instance: number): Ability => abilities.get(instances.get(instance) ?? -1) ?? { name: "Unknown ability", mode: "passive", rank: 0 },
    card: (id: number) => cards.get(id),
    docked: (f: Fields) =>
      void dock.set(int(f, 1), { kind: RUNE_KINDS[int(f, 2)] ?? "champion", name: cards.get(int(f, 3))?.name ?? "Unknown rune", cost: int(f, 4), status: 0 }),
    dockChange: (f: Fields): Dock | null => {
      const rune = dock.get(int(f, 1));
      if (!rune) return null;
      const before = `${rune.status}|${rune.cost}`;
      for (const p of nested(f, 2)) {
        if (p.ints.has(1)) rune.status = int(p, 1);
        if (p.ints.has(3)) rune.cost = int(p, 3);
      }
      return before === `${rune.status}|${rune.cost}` ? null : rune;
    },
  };
}
