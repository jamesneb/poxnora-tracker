import { slug, type Faction, type Rune, type SeenMatch } from "../domain.ts";
import { actionsIn, GAME_ACTIONS } from "./actions.ts";
import { named } from "./factions.ts";
import type { Frame } from "./frames.ts";
import { all, int, ints, readFields, text, type Fields } from "./protobuf.ts";

const PLAYER_INFO = 40;
const END_GAME = 32;
/** Sent for the runes in your own dock: which rune it is, and the number of the card that describes it. */
const RUNE = { message: 3, id: 1, card: 3 };
/** What describes a champion or relic, a spell, or equipment, by message number, and the field listing its factions. */
const CARD_FACTIONS: Record<number, number> = { 4: 10, 5: 8, 6: 7 };
const CARD = { owner: 1, number: 2, name: 3 };
const CODE = /^(champion|relic|spell|equipment)\.name\.(\d+)$/;
/** How the battle log mentions a rune. Summoned units have the rune number -1 and do not match. */
const LOGGED = /rune="(\d+)"[^>]*>((?:champion|relic|spell|equipment)\.name\.\d+)</g;
/** Runes are numbered through the battlegroups in player order: 0 to 29, then 30 to 59. Later numbers are made during play. */
const BATTLEGROUP_SIZE = 30;
type Player = { id: number; name: string; faction: Faction[] };
type Card = { owner: string; rune: Rune; factions: Faction[] };
/** `cards` is by the number the match gives each card; `firstOther` is the lowest number given to anything else.
 * `logged` and `docked` say which card a rune is, by rune number: the first by name, the second by card number. */
type Playing = { startedAt: number; players: Map<number, Player>; cards: Map<number, Card>; firstOther: number; logged: Map<number, string>; docked: Map<number, number> };

/**
 * What a player brought, as far as it was revealed. The match numbers both battlegroups first, then the shrines and
 * fonts, then whatever is summoned along the way, so only cards numbered before the first shrine were brought.
 *
 * The player's own message names one faction. A split deck shows in a card that belongs only to another one; a card of
 * several factions says nothing certain.
 *
 * Identical copies share one card, so copies are counted by rune number wherever those show more of them.
 */
function battlegroup({ cards, firstOther, logged, docked }: Playing, p: Player): SeenMatch["winners"][number] {
  const brought = [...cards].filter(([number, c]) => number < firstOther && c.owner === slug(p.name)).map(([, c]) => c);
  const names = new Map([...[...docked].map(([id, card]) => [id, cards.get(card)?.rune.name] as const), ...logged]);
  const own = [...names].flatMap(([id, name]) => (Math.floor(id / BATTLEGROUP_SIZE) === p.id ? [name] : []));
  const runes = [...new Map(brought.map((c) => [c.rune.name, c.rune])).values()].flatMap((rune) => {
    const copies = Math.max(brought.filter((c) => c.rune.name === rune.name).length, own.filter((name) => name === rune.name).length);
    return Array<Rune>(copies).fill(rune);
  });
  const others = brought.flatMap((c) => (c.factions.length === 1 ? c.factions : []));
  return { name: p.name, factions: [...new Set([...p.faction, ...others])].slice(0, 2), runes };
}

/** Follows matches through the server's messages and answers each one as it ends, never before. */
export function createRecorder() {
  let playing: Playing | null = null;

  const joined = (f: Fields, at: number) => {
    const p: Player = { id: int(f, 4), name: text(f, 1), faction: named([int(f, 3)]) };
    const seated = playing?.players.get(p.id);
    if (seated && slug(seated.name) === slug(p.name)) return;
    if (!playing || seated) playing = { startedAt: at, players: new Map(), cards: new Map(), firstOther: Infinity, logged: new Map(), docked: new Map() };
    playing.players.set(p.id, p);
  };

  const described = (kind: number, f: Fields) => {
    if (!playing) return;
    const number = int(f, CARD.number);
    const name = text(f, CARD.name);
    const code = name.match(CODE);
    if (!code) playing.firstOther = Math.min(playing.firstOther, number);
    else playing.cards.set(number, { owner: slug(text(f, CARD.owner)), rune: { kind: code[1] as Rune["kind"], id: Number(code[2]), name }, factions: named(ints(f, CARD_FACTIONS[kind])) });
  };

  const ended = (f: Fields, at: number): SeenMatch[] => {
    const was = playing;
    playing = null;
    if (!was) return [];
    const side = (field: number) =>
      all(f, field).flatMap((b) => readFields(b).map((s) => was.players.get(int(s, 1))).unwrapOr(undefined) ?? []).map((p) => battlegroup(was, p));
    const [winners, losers] = [side(1), side(2)];
    if (!winners.length || !losers.length) return [];
    return [{ startedAt: new Date(was.startedAt).toISOString(), endedAt: new Date(at).toISOString(), winners, losers }];
  };

  return ({ at, type, body }: Frame): SeenMatch[] => {
    if (type !== GAME_ACTIONS) return [];
    const actions = actionsIn(body);
    for (const [, id, name] of body.toString("latin1").matchAll(LOGGED)) playing?.logged.set(Number(id), name);
    return actions.flatMap(({ kind, fields }) => {
      if (kind === PLAYER_INFO) joined(fields, at);
      else if (kind in CARD_FACTIONS) described(kind, fields);
      else if (kind === RUNE.message) playing?.docked.set(int(fields, RUNE.id), int(fields, RUNE.card));
      else if (kind === END_GAME) return ended(fields, at);
      return [];
    });
  };
}
