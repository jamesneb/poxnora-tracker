import { effectsOf, type Change, type Spend } from "./nora-effects.ts";
import { rulesOn } from "./nora-price.ts";
import { expire, tick, type Pending, type Watch } from "./nora-watch.ts";
import { inPlay, placeTurn, track, worldOf, type World } from "./nora-world.ts";
import { other, type Action, type Replay, type Side, type Unit } from "./model.ts";
import type { Flow } from "./nora-rules.ts";

export type { Change, Spend };
export const START = { first: 60, second: 92 } as const;
export const SHRINE_INCOME = 45;
export const AVATAR_INCOME = 25;
export const FONT_INCOME = 12;
const GLOBE_SHARE = 15;
const SUMMONED_GLOBE = 10;

export type LedgerTurn = { turn: number; income: number; globes: number; abilities: number; spent: number; unseen: number; bank: number };
export type Ledger = { side: Side; start: number; turns: LedgerTurn[]; spends: Spend[]; changes: Change[]; unknown: { name: string; times: number }[]; bank: number; guessedGlobes: number; unseen: number };

const globeOf = (u: Unit) => (u.summoned ? SUMMONED_GLOBE : Math.round((u.cost * GLOBE_SHARE) / 100));

function globeValues(r: Replay, units: Map<number, Unit>) {
  const drops = r.actions.flatMap((a) => a.kills).map((k) => ({ at: k.place.join(":"), victim: units.get(k.victim), claimed: false }));
  const value = new Map<Action, { side: Side | null; amount: number; guessed: boolean }[]>();
  for (const a of r.actions) {
    value.set(a, a.pickups.map((p) => {
      const drop = drops.find((d) => !d.claimed && d.at === p.place.join(":"));
      if (drop) drop.claimed = true;
      return { side: p.side, amount: p.amount ?? (drop?.victim ? globeOf(drop.victim) : SUMMONED_GLOBE), guessed: p.amount === null };
    }));
  }
  return value;
}

function flowsIn(w: World): [Side, Flow][] {
  return inPlay(w).flatMap((u) => (u.side === null ? [] : rulesOn(w, u).flatMap(([, r]) => r.flows.map((f) => [u.side!, f] as [Side, Flow]))));
}

function flowed(changes: Change[], flows: [Side, Flow][], a: Action): Change[] {
  const out: Change[] = [];
  for (const c of changes) {
    let amount = c.amount;
    for (const [holder, f] of flows) {
      if (f.kind !== "split" || amount <= 0) continue;
      if (c.side !== holder) out.push({ ...c, side: holder, amount: Math.floor((amount * f.pass) / 100), why: "Nora Leech" });
      amount = Math.floor((amount * f.keep) / 100);
    }
    out.push({ ...c, amount });
    if (amount > 0 && flows.some(([, f]) => f.kind === "mirror")) out.push({ ...c, side: other(c.side), amount, why: "Nora Link" });
  }
  for (const [, f] of flows) if (f.kind === "tithe" && a.kind === "spell" && a.side !== null) out.push({ turn: a.turn, side: other(a.side), amount: Math.floor((a.cost * f.share) / 100), why: "Nora Pearls" });
  return out.filter((c) => c.amount !== 0);
}

/**
 * Each side's bank, worked out from what reaches the board: starting nora, the shrine (or the avatar it became), fonts held as
 * each turn began, nora globes, every ability, spell, relic and equipment whose card text makes, takes or saves nora, and every
 * card played in the open. Only cards a player keeps hidden stay out of it.
 */
export function ledgersOf(r: Replay): [Ledger, Ledger] | null {
  if (r.first === null || r.partial) return null;
  const w = worldOf(r);
  const globes = globeValues(r, w.units);
  const bank: [number, number] = [r.first === 0 ? START.first : START.second, r.first === 1 ? START.first : START.second];
  const make = (side: Side): Ledger => ({ side, start: bank[side], turns: [], spends: [], changes: [], unknown: [], bank: 0, guessedGlobes: 0, unseen: 0 });
  const out: [Ledger, Ledger] = [make(0), make(1)];
  const avatar = new Set<Side>();
  const unknown = [new Map<string, number>(), new Map<string, number>()];
  const watches: Watch[] = [];
  const pending: Pending[] = [];

  for (const t of r.turns) {
    placeTurn(w, r, t.n);
    expire(w, pending);
    const rows = out.map(() => ({ turn: t.n, income: 0, globes: 0, abilities: 0, spent: 0, unseen: 0, bank: 0 }));
    rows[t.side].income = (avatar.has(t.side) ? AVATAR_INCOME : SHRINE_INCOME) + FONT_INCOME * t.startFonts[t.side];
    bank[t.side] += rows[t.side].income;
    for (const a of r.actions.filter((x) => x.turn === t.n)) {
      const fx = effectsOf(a, w, (s) => Math.max(0, bank[s]), pending);
      for (const s of fx.spends) if (a.side !== null) { out[a.side].spends.push(s); rows[a.side].spent += s.cost; bank[a.side] -= s.cost; }
      for (const raw of flowed([...fx.changes, ...tick(w, a, watches)], flowsIn(w), a)) {
        const c = raw.amount < 0 && !raw.sure ? { ...raw, amount: Math.max(raw.amount, -Math.max(0, bank[raw.side])) } : raw;
        if (c.amount === 0) continue;
        out[c.side].changes.push(c); rows[c.side].abilities += c.amount; bank[c.side] += c.amount;
      }
      for (const g of globes.get(a) ?? []) if (g.side !== null) { rows[g.side].globes += g.amount; bank[g.side] += g.amount; if (g.guessed) out[g.side].guessedGlobes++; }
      for (const { side, name } of fx.unknown) unknown[side].set(name, (unknown[side].get(name) ?? 0) + 1);
      fx.transfigured.forEach((s) => avatar.add(s));
      watches.push(...fx.watches);
      pending.push(...fx.pending);
      track(w, a);
      for (const s of [0, 1] as const) if (bank[s] < 0) { rows[s].unseen -= bank[s]; out[s].unseen -= bank[s]; bank[s] = 0; }
    }
    rows.forEach((row, s) => { row.bank = bank[s]; out[s].turns.push(row); });
  }
  out.forEach((l, s) => { l.bank = bank[s]; l.unknown = [...unknown[s]].map(([name, times]) => ({ name, times })); });
  return out;
}
