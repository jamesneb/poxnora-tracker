import { matchId, type MatchEvent } from "../match/events.ts";
import { actionsIn, GAME_ACTIONS, type Action } from "./actions.ts";
import { named } from "./factions.ts";
import type { Frame } from "./frames.ts";
import type { GameText } from "./game-text.ts";
import { createCards, nested, statsIn } from "./match-cards.ts";
import { costsIn, linesIn } from "./match-log.ts";
import { int, ints, text, type Fields } from "./protobuf.ts";

type Bare = MatchEvent extends infer E ? (E extends MatchEvent ? Omit<E, "at" | "g"> : never) : never;
export type Reading = { id: string; events: MatchEvent[]; over: boolean };
type Playing = { id: string; cards: ReturnType<typeof createCards>; players: Map<number, string>; units: Set<number>; group: number; started: boolean };

const PLAYER = 40, DEFEAT = 32, LOG = 29;

function readers(p: Playing, words: GameText, actions: Action[]): Record<number, (f: Fields) => Bare[]> {
  const { cards } = p;
  const costs = costsIn(actions.filter((a) => a.kind === LOG).map((a) => a.fields), words);
  const cast = new Set<number>();
  const quiet = (learn: (f: Fields) => void) => (f: Fields) => (learn(f), []);
  const stat = (now: boolean) => (f: Fields) => statsIn(f, 2).map(([name, by]): Bare => ({ k: "stat", unit: int(f, 1), stat: name, by, now }));
  const ranked = (rank: number) => (rank ? { rank } : {});
  const gain = (f: Fields) => cards.grant(f).map((a): Bare => ({ k: "gain", unit: int(f, 1), ability: a.name, mode: a.mode, ...ranked(a.rank) }));

  return {
    3: quiet(cards.docked), 4: quiet(cards.unit), 5: quiet(cards.spell), 6: quiet(cards.equipment), 7: quiet(cards.ability),
    8: stat(false), 9: stat(true), 17: gain, 18: gain,
    11: (f) => { const r = cards.dockChange(f); return r ? [{ k: "dock", rune: int(f, 1), kind: r.kind, name: r.name, cost: r.cost, status: r.status }] : []; },
    12: (f) => [{ k: "nora", by: int(f, 1), from: int(f, 2) }],
    14: (f) => {
      const [unit, card] = [int(f, 3), cards.card(int(f, 2))];
      if (!card || card.kind === "spell" || card.kind === "equipment" || p.units.has(unit)) return [];
      p.units.add(unit);
      const s = card.stats;
      return [{
        k: "deploy", unit, kind: card.kind, name: card.name, code: card.code, owner: text(f, 1), row: int(f, 4), col: int(f, 5),
        summoned: p.started && !costs.deployed.has(unit), cost: Math.max(0, s.cost ?? 0), hp: s.hp ?? 0, ap: s.ap ?? 0, maxAp: s.maxAp ?? 0,
        speed: s.speed ?? 0, damage: s.damage ?? 0, range: s.range ?? 0, defense: s.defense ?? 0, minRange: s.minRange ?? 0, ...(card.size ? { size: card.size } : {}),
      }];
    },
    16: (f) => {
      const rune = int(f, 5);
      if (cast.has(rune)) return [];
      cast.add(rune);
      return [{ k: "spell", owner: text(f, 1), name: cards.card(int(f, 2))?.name ?? "Unknown spell", rune, cost: costs.runes.get(rune) ?? [...costs.runes.values()][0] ?? 0, row: int(f, 3), col: int(f, 4) }];
    },
    20: (f) => [{ k: "move", unit: int(f, 2), from: [int(f, 3), int(f, 4)], to: [int(f, 5), int(f, 6)], walked: int(f, 1) === 1 }],
    13: (f) => [{ k: "ground", row: int(f, 1), col: int(f, 2), flags: int(f, 3) }],
    19: (f) => [{ k: "lose", unit: int(f, 1), abilities: ints(f, 2).map((i) => cards.abilityOf(i).name) }],
    21: (f) => { const a = cards.abilityOf(int(f, 2)); return [{ k: "use", unit: int(f, 1), ability: a.name, mode: a.mode, status: int(f, 5), row: int(f, 3), col: int(f, 4), ...ranked(a.rank) }]; },
    23: (f) => [{ k: "effect", unit: int(f, 3), effect: int(f, 5), name: words.word(text(f, 1)), good: int(f, 6) === 1, category: int(f, 8), turns: int(f, 7) }],
    26: (f) => [{ k: "uneffect", unit: int(f, 1), effect: int(f, 2) }],
    27: (f) => [{ k: "unplace", effect: int(f, 2) }],
    28: (f) => [{ k: "place", effect: int(f, 10), name: words.word(nested(f, 2).map((n) => text(n, 1))[0] ?? ""), owner: text(f, 3), row: int(f, 5), col: int(f, 6), size: int(f, 7), radius: int(f, 8), turns: int(f, 12), good: int(f, 11) === 1 }],
    29: (f) => linesIn(f, words).flatMap((l): Bare[] => {
      const equip = l.key === "equipment.equip" ? costs.equips.shift() : undefined;
      return equip ? [{ k: "equip", ...equip }, l] : [l];
    }),
    30: () => { p.started = true; return [{ k: "start" }]; },
    31: (f) => [{ k: "turn", team: int(f, 1) }],
    32: (f) => [{ k: "end", winners: nested(f, 1).map((s) => int(s, 1)), losers: nested(f, 2).map((s) => int(s, 1)) }],
    33: (f) => [{ k: "control", unit: int(f, 1), owner: text(f, 2) }],
    34: (f) => [{ k: "gone", unit: int(f, 1) }],
    40: (f) => [{ k: "player", id: int(f, 4), name: text(f, 1), faction: named([int(f, 3)])[0] ?? null }],
    62: (f) => nested(f, 1).map((t): Bare => ({ k: "team", id: int(t, 1), players: ints(t, 5) })),
  };
}

export function createMatchReader(words: () => GameText) {
  let playing: Playing | null = null;
  let missed = false;

  return ({ at, type, body, lost }: Frame): Reading | null => {
    missed ||= Boolean(lost);
    if (type !== GAME_ACTIONS) return null;
    const actions = actionsIn(body);
    const arriving = actions.filter((a) => a.kind === PLAYER).map(({ fields }) => [int(fields, 4), text(fields, 1)] as const);
    const back = arriving.length > 0 && playing !== null && arriving.every(([id, name]) => playing?.players.get(id) === name);
    if (arriving.length && !back) {
      const seated = playing && arriving.every(([id]) => !playing?.players.has(id)) && !playing.started;
      if (!seated) playing = { id: matchId(Math.round(at)), cards: createCards(words()), players: new Map(), units: new Set(), group: 0, started: false };
    }
    if (!playing) return null;
    const p = playing;
    arriving.forEach(([id, name]) => p.players.set(id, name));
    const read = readers(p, words(), actions);
    const stamp = { at: Math.round(at), g: p.group++ };
    const found = actions.flatMap(({ kind, fields }) => read[kind]?.(fields) ?? []);
    const gap = missed && p.started;
    missed = false;
    const events = [...(gap ? [{ k: "gap" } as const] : []), ...(back ? [{ k: "rejoin" } as const] : []), ...found].map((e) => ({ ...e, ...stamp }) as MatchEvent);
    const over = actions.some((a) => a.kind === DEFEAT);
    if (over) playing = null;
    return events.length || over ? { id: p.id, events, over } : null;
  };
}
