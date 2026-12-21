import type { EventOf, MatchEvent } from "./events.ts";
import { isFighter, sum, worth, type Action, type Placed, type Ready, type Side, type Turn, type Unit } from "./model.ts";

const HELD = new Set([2, 3, 20]);
const READY = 1;

export function createState(events: MatchEvent[], me: string) {
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const people = [...new Map(events.flatMap((e) => (e.k === "player" ? [[e.id, e] as const] : []))).values()];
  const teams = events.flatMap((e) => (e.k === "team" ? [e] : []));
  const mine = people.find((p) => same(p.name, me)) ?? people[people.length - 1];
  const myTeam = teams.find((t) => mine && t.players.includes(mine.id));
  const sideOfPlayer = (id: number): Side => (id === mine?.id || myTeam?.players.includes(id) ? 0 : 1);
  const players = people.map((p) => ({ name: p.name, faction: p.faction, side: sideOfPlayer(p.id) }));
  const sideOf = (name: string): Side | null => players.find((p) => same(p.name, name))?.side ?? null;
  const sideOfTeam = (id: number): Side => (myTeam ? (id === myTeam.id ? 0 : 1) : sideOfPlayer(teams.find((t) => t.id === id)?.players[0] ?? -1));

  const units = new Map<number, Unit>();
  const effects = new Map<string, { name: string; category: number }>();
  const dock = new Map<number, EventOf<"dock">>();
  const fonts = new Map<number, Side>();

  const deploy = (e: EventOf<"deploy">, turn: number): Unit => {
    const unit: Unit = {
      id: e.unit, name: e.name, kind: e.kind, side: sideOf(e.owner), summoned: e.summoned, cost: e.cost, order: units.size,
      hp: e.hp, maxHp: e.hp, ap: e.ap, maxAp: e.maxAp, speed: e.speed, row: e.row, col: e.col, turn, died: null, left: null,
      gained: 0, moved: 0, attacked: 0, ability: 0, drained: 0, capped: 0, steps: 0, dealt: 0, friendly: 0, taken: 0, healing: 0, healed: 0,
      overkill: 0, kills: 0, killValue: 0, attacks: 0, crits: 0, misses: 0, globes: 0, cappedOn: null, firstDamage: null, turns: 0, idle: 0, uses: [],
    };
    units.set(e.unit, unit);
    return unit;
  };

  const alive = () => [...units.values()].filter((u) => u.died === null && u.left === null);
  const valueOf = (side: Side) => sum(alive().filter((u) => u.side === side), worth);
  const held = (unit: number) => [...effects].some(([key, e]) => key.startsWith(`${unit}:`) && HELD.has(e.category));
  const ready = (): Ready[] =>
    [...dock.values()].filter((r) => r.kind === "champion" && r.status === READY).map(({ name, cost }) => ({ name, cost })).sort((a, b) => a.cost - b.cost);
  const holder = (u: Unit) => (u.kind === "font" ? fonts.get(u.id) ?? null : u.side);
  const board = (): Placed[] => alive().map((u) => ({ unit: u.id, side: holder(u), row: u.row, col: u.col, hp: u.hp, maxHp: u.maxHp, ap: u.ap }));
  const fontCount = (): [number, number] => [[...fonts.values()].filter((s) => s === 0).length, [...fonts.values()].filter((s) => s === 1).length];

  return { players, units, effects, dock, fonts, sideOf, sideOfTeam, deploy, alive, valueOf, held, ready, board, fontCount };
}
export type State = ReturnType<typeof createState>;

const tookPart = (actions: Action[], turn: number) =>
  new Set(actions.filter((a) => a.turn === turn && a.kind !== "start" && a.kind !== "effects").flatMap((a) => a.actor ?? []));

export function closeTurn(state: State, turn: Turn, actions: Action[], at: number, before: { bank: number; ready: Ready[] }, cut = false) {
  const fighters = state.alive().filter((u) => isFighter(u) && u.side === turn.side && u.turn < turn.n);
  const acted = tookPart(actions, turn.n);
  const free = cut ? [] : fighters.filter((u) => !state.held(u.id) && u.gained > 0);
  const idle = free.filter((u) => !acted.has(u.id));
  if (!cut) fighters.forEach((u) => u.turns++);
  idle.forEach((u) => u.idle++);
  const deployed = turn.deploys.some((id) => { const u = state.units.get(id); return u !== undefined && isFighter(u) && !u.summoned; });
  Object.assign(turn, {
    seconds: Math.round((at - turn.at) / 1000), bankEnd: before.bank, unspentAp: sum(fighters, (u) => u.ap), idle: idle.map((u) => u.id),
    ready: turn.side === 0 && !deployed && !cut ? before.ready : [], fonts: state.fontCount(), value: [state.valueOf(0), state.valueOf(1)], board: state.board(),
  });
}
