import type { Site } from "./board.ts";
import type { EventOf, MatchEvent } from "./events.ts";

export type Side = 0 | 1;
export type Use = { name: string; mode: EventOf<"use">["mode"]; chosen: number; triggered: number };
export type Unit = {
  id: number; name: string; kind: EventOf<"deploy">["kind"]; side: Side | null; summoned: boolean; cost: number; order: number;
  hp: number; maxHp: number; ap: number; maxAp: number; speed: number; row: number; col: number;
  turn: number; died: number | null; left: number | null;
  gained: number; moved: number; attacked: number; ability: number; drained: number; capped: number; steps: number;
  dealt: number; friendly: number; taken: number; healing: number; healed: number; overkill: number; kills: number; killValue: number;
  attacks: number; crits: number; misses: number; globes: number; cappedOn: number | null; firstDamage: number | null; turns: number; idle: number;
  uses: Use[];
};
export type Spot = [row: number, col: number];
export type Hit = { turn: number; action: number; from: number | null; side: Side | null; to: number; amount: number; type: string; label: string; overkill: number; hp: number; line: [Spot, Spot] | null };
export type Heal = { turn: number; action: number; from: number | null; to: number; amount: number };
export type Kill = { turn: number; action: number; victim: number; by: number | null; side: Side | null; label: string; value: number; place: Spot };
export type Note = { unit: number; text: string; good: boolean };
export type Pickup = { turn: number; unit: number; side: Side | null; amount: number | null; place: Spot };
export type Fired = { unit: number | null; name: string; logged: boolean; side?: Side | null; about?: string };
export type Mark = { unit: number; effect: number; name: string; on: boolean };
export type Shift = { unit: number; stat: "ap" | "charges"; by: number };
export type ActionKind = "start" | "deploy" | "move" | "attack" | "ability" | "spell" | "equip" | "effects";
export type Action = {
  i: number; turn: number; at: number; side: Side | null; kind: ActionKind; actor: number | null; name: string; target: number | null; spot: Spot | null;
  ap: number; steps: number; path: [number, number][]; result: "crit" | "miss" | null; nora: number; cost: number;
  hits: Hit[]; heals: Heal[]; kills: Kill[]; notes: Note[]; pickups: Pickup[]; fired: Fired[]; marks: Mark[]; shifts: Shift[]; lines: string[];
};
export type Ready = { name: string; cost: number };
export type Placed = { unit: number; side: Side | null; row: number; col: number; hp: number; maxHp: number; ap: number };
export type Turn = {
  n: number; side: Side; at: number; seconds: number; bankStart: number; bankEnd: number; unspentAp: number; idle: number[];
  ready: Ready[]; startFonts: [number, number]; fonts: [number, number]; value: [number, number]; board: Placed[]; deploys: number[]; spent: number;
};
export type Income = { source: string; amount: number };
export type Replay = {
  players: { name: string; faction: string | null; side: Side }[]; units: Unit[]; turns: Turn[]; actions: Action[]; sites: Site[]; first: Side | null;
  income: Income[]; partial: boolean; rejoined: boolean; over: boolean; winner: Side | null; startedAt: number; endedAt: number;
};

export const other = (s: Side): Side => (s === 0 ? 1 : 0);
export const sum = <T>(list: readonly T[], of: (t: T) => number) => list.reduce((n, t) => n + of(t), 0);
export const spentAp = (u: Unit) => u.moved + u.attacked + u.ability;
export const isFighter = (u: Unit) => u.kind === "champion";
export const worth = (u: Unit) => (u.summoned ? 0 : u.cost);

export function groupsOf(events: MatchEvent[]): MatchEvent[][] {
  const groups: MatchEvent[][] = [];
  let last = -1;
  for (const e of events) {
    if (e.g !== last || e.k === "turn") groups.push([]);
    last = e.g;
    groups[groups.length - 1].push(e);
  }
  return groups;
}
