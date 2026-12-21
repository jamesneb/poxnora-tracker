import { coach, type Finding } from "./coach.ts";
import type { MatchFile } from "./events.ts";
import { METRICS, metricsOf, totalsOf, type Metrics, type Totals } from "./metrics.ts";
import { isFighter, spentAp, worth, type Replay } from "./model.ts";
import { ledgersOf, type Ledger } from "./nora.ts";
import { replay } from "./replay.ts";

export type Swing = { turn: number; change: number; text: string };
export type Analysis = Replay & { id: string; me: string; totals: [Totals, Totals]; metrics: [Metrics, Metrics]; coach: Finding[]; swings: Swing[]; definitions: typeof METRICS; nora: [Ledger, Ledger] | null };

const STEALTH = 8;
const TOP_SWINGS = 4;

export function withoutHidden(file: MatchFile): MatchFile {
  const owners = new Map(file.events.flatMap((e) => (e.k === "deploy" ? [[e.unit, e.owner.toLowerCase()] as const] : [])));
  const hidden = new Map<string, number>();
  const events = file.events.filter((e) => {
    if (e.k === "effect" && e.category === STEALTH) hidden.set(`${e.unit}:${e.effect}`, e.unit);
    if (e.k === "uneffect") hidden.delete(`${e.unit}:${e.effect}`);
    return e.k !== "move" || owners.get(e.unit) === file.me.toLowerCase() || ![...hidden.values()].includes(e.unit);
  });
  return { ...file, events };
}

function swingsOf(r: Replay): Swing[] {
  const names = new Map(r.units.map((u) => [u.id, u.name]));
  return r.turns.flatMap((t, i) => {
    const before = r.turns[i - 1]?.value ?? [0, 0];
    const change = t.value[0] - t.value[1] - (before[0] - before[1]);
    const kills = r.actions.filter((a) => a.turn === t.n).flatMap((a) => a.kills).filter((k) => k.value > 0);
    const parts = kills.length ? `${kills.map((k) => names.get(k.victim)).join(", ")} died` : "";
    return kills.length ? [{ turn: t.n, change, text: parts }] : [];
  }).sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, TOP_SWINGS);
}

export function analyze(file: MatchFile): Analysis {
  const r = replay(file.over ? file : withoutHidden(file));
  const totals: [Totals, Totals] = [totalsOf(r, 0), totalsOf(r, 1)];
  const metrics: [Metrics, Metrics] = [metricsOf(r, 0, totals[0], totals[1]), metricsOf(r, 1, totals[1], totals[0])];
  return { ...r, id: file.id, me: file.me, totals, metrics, coach: coach(r, totals[0], totals[1], metrics[0]), swings: swingsOf(r), definitions: METRICS, nora: ledgersOf(r) };
}

export function digestOf(a: Analysis) {
  const champions = a.units.filter((u) => u.side === 0 && isFighter(u) && !u.summoned).map((u) => ({
    name: u.name, turn: u.turn, cost: worth(u), dealt: u.dealt, taken: u.taken, healing: u.healing, kills: u.kills, killValue: u.killValue, died: u.died !== null,
    moved: u.moved, attacked: u.attacked, ability: u.ability, spent: spentAp(u), capped: u.capped, idle: u.idle, turns: u.turns,
  }));
  const named = (side: 0 | 1) => a.players.filter((p) => p.side === side).map((p) => ({ name: p.name, faction: p.faction }));
  return {
    id: a.id, startedAt: a.startedAt, endedAt: a.endedAt, over: a.over, partial: a.partial, won: a.winner === null ? null : a.winner === 0,
    turns: a.turns.length, mine: named(0), theirs: named(1), kills: a.totals[0].kills, lost: a.totals[0].lost, damage: a.totals[0].damage, taken: a.totals[1].damage, metrics: a.metrics[0], champions,
  };
}
export type Digest = ReturnType<typeof digestOf>;
