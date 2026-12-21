import { steps } from "./board.ts";
import { NORA_RULES, type Count, type Test } from "./nora-rules.ts";
import { other, type Action, type Replay, type Side, type Spot, type Unit } from "./model.ts";

export type World = {
  units: Map<number, Unit>; all: Unit[]; turn: number; dead: Set<number>;
  where: Map<number, Spot>; active: Map<number, Map<number, string>>; charges: Map<number, number>; lastCharges: Map<number, number>;
  gear: Map<number, { name: string; cost: number; side: Side }[]>; globes: Spot[]; fonts: Map<number, Side | null>;
};

export function worldOf(r: Replay): World {
  return {
    units: new Map(r.units.map((u) => [u.id, u])), all: r.units, turn: 0, dead: new Set(),
    where: new Map(), active: new Map(), charges: new Map(), lastCharges: new Map(), gear: new Map(), globes: [], fonts: new Map(),
  };
}

export function placeTurn(w: World, r: Replay, turn: number) {
  w.turn = turn;
  const board = r.turns[turn - 2]?.board ?? [];
  for (const p of board) {
    w.where.set(p.unit, [p.row, p.col]);
    if (w.units.get(p.unit)?.kind === "font") w.fonts.set(p.unit, p.side);
  }
}

export function track(w: World, a: Action) {
  if (a.actor !== null && a.path.length) w.where.set(a.actor, a.path[a.path.length - 1]);
  for (const m of a.marks) {
    const on = w.active.get(m.unit) ?? new Map<number, string>();
    if (m.on) on.set(m.effect, m.name.toLowerCase()); else on.delete(m.effect);
    w.active.set(m.unit, on);
  }
  for (const s of a.shifts) if (s.stat === "charges") w.charges.set(s.unit, (w.charges.get(s.unit) ?? 0) + s.by);
  for (const k of a.kills) {
    w.dead.add(k.victim);
    w.lastCharges.set(k.victim, w.charges.get(k.victim) ?? 0);
    w.globes.push(k.place);
  }
  for (const p of a.pickups) {
    const i = w.globes.findIndex((g) => g[0] === p.place[0] && g[1] === p.place[1]);
    if (i >= 0) w.globes.splice(i, 1);
  }
  if (a.kind === "equip" && a.actor !== null && a.side !== null) w.gear.set(a.actor, [...(w.gear.get(a.actor) ?? []), { name: a.name, cost: a.cost, side: a.side }]);
}

export const alive = (w: World, u: Unit) => u.turn <= w.turn && !w.dead.has(u.id) && (u.left === null || u.left > w.turn);
export const inPlay = (w: World) => w.all.filter((u) => alive(w, u));
const traitsOf = (u: Unit) => [...(NORA_RULES.champions[u.name]?.t ?? []), ...u.uses.map((x) => x.name.toLowerCase()), u.name.toLowerCase()];
const kin = (a: Unit, b: Unit) => (NORA_RULES.champions[a.name]?.t ?? []).some((t) => (NORA_RULES.champions[b.name]?.t ?? []).includes(t));

export function passes(w: World, u: Unit | null, t: Test | undefined, side: Side, holder: Unit | null): boolean {
  if (!t) return true;
  if (!u) return false;
  const mine = traitsOf(u);
  return (t.side === undefined || u.side === (t.side === "friendly" ? side : other(side)))
    && (t.kind === undefined || u.kind === t.kind)
    && (t.real === undefined || !u.summoned)
    && (t.summoned === undefined || u.summoned)
    && (t.traits === undefined || t.traits.some((x) => mine.some((m) => m === x || m.startsWith(`${x} `) || m.includes(x))))
    && (t.kin === undefined || (holder !== null && holder !== u && kin(u, holder)))
    && (t.ability === undefined || u.uses.some((x) => x.name.toLowerCase() === t.ability))
    && (t.effect === undefined || [...(w.active.get(u.id)?.values() ?? [])].some((n) => n.includes(t.effect!)))
    && (t.named === undefined || u.name.toLowerCase().includes(t.named))
    && (t.minCost === undefined || u.cost >= t.minCost)
    && (t.equipped === undefined || (w.gear.get(u.id)?.length ?? 0) > 0)
    && (t.within === undefined || (holder !== null && steps(w.where.get(u.id) ?? [u.row, u.col], w.where.get(holder.id) ?? [holder.row, holder.col]) <= t.within));
}

export function countOf(w: World, per: Count, a: Action, side: Side, holder: Unit | null): number | null {
  if ("test" in per) return inPlay(w).filter((u) => u !== holder && passes(w, u, per.test, side, holder)).length;
  const friendly = (id: number) => w.units.get(id)?.side === side;
  switch (per.fact) {
    case "charges": {
      const spent = -a.shifts.filter((s) => s.stat === "charges" && s.unit === holder?.id && s.by < 0).reduce((n, s) => n + s.by, 0);
      return spent || Math.max(0, ...a.kills.filter((k) => friendly(k.victim)).map((k) => w.lastCharges.get(k.victim) ?? 0), ...[...w.dead].filter(friendly).map((id) => w.lastCharges.get(id) ?? 0));
    }
    case "ap": return -a.shifts.filter((s) => s.stat === "ap" && s.by < 0 && friendly(s.unit) && !w.units.get(s.unit)?.summoned).reduce((n, s) => n + s.by, 0);
    case "hits": return new Set(a.hits.filter((h) => w.units.get(h.to)?.kind === "champion" && !w.units.get(h.to)?.summoned && !friendly(h.to)).map((h) => h.to)).size;
    case "fonts": return [...w.fonts.values()].filter((s) => s !== null).length;
    case "globes": return a.spot ? w.globes.filter((g) => steps(g, a.spot!) <= 3).length : null;
    default: return null;
  }
}
