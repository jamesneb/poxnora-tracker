import type { Price, Term } from "./nora-rules.ts";
import { alive, type World } from "./nora-world.ts";
import { other, type Action, type Side } from "./model.ts";

export type Change = { turn: number; side: Side; amount: number; why: string; sure?: boolean };
export type Watch = { side: Side; to: Side; why: string; term: Term; unit: number | null; effects: number[]; until: number; amount: number; tally: number };
export type Pending = { side: Side; price: Price; why: string; until: number | null; holder: number | null };

const ended = (a: Action, x: Watch) => a.marks.some((m) => !m.on && m.unit === x.unit && x.effects.includes(m.effect));
const killed = (a: Action, unit: number | null) => a.kills.some((k) => k.victim === unit);

function step(w: World, a: Action, x: Watch): { pay: number; done: boolean } {
  const turnOver = a.turn > x.until;
  switch (x.term.when) {
    case "ends": {
      if (killed(a, x.unit) || (x.unit !== null && w.dead.has(x.unit))) return { pay: 0, done: true };
      const over = x.effects.length ? ended(a, x) : a.kind === "start" && turnOver;
      return { pay: over ? x.amount : 0, done: over };
    }
    case "dies": {
      if (killed(a, x.unit)) return { pay: x.amount, done: true };
      return { pay: 0, done: x.effects.length ? ended(a, x) : turnOver };
    }
    case "later": return a.kind === "start" && a.turn >= x.until ? { pay: x.amount, done: true } : { pay: 0, done: false };
    case "during": {
      if (turnOver) return { pay: 0, done: true };
      const hit = a.kind === "attack" && a.side === other(x.side) && a.result !== "miss" && a.hits.length > 0;
      return { pay: hit ? x.amount : 0, done: false };
    }
    case "turns": {
      if (turnOver) return { pay: 0, done: true };
      return { pay: a.kind === "start" && a.side === x.side ? x.amount : 0, done: false };
    }
    case "attacks": {
      if (x.unit === null || killed(a, x.unit)) return { pay: 0, done: true };
      if (a.kind === "attack" && a.actor === x.unit) x.tally++;
      return x.tally >= (x.term.turns ?? 1) ? { pay: x.amount, done: true } : { pay: 0, done: false };
    }
    case "gone": {
      x.tally += a.hits.filter((h) => h.to === x.unit && h.from === null).reduce((n, h) => n + h.amount, 0);
      return killed(a, x.unit) ? { pay: x.amount * x.tally, done: true } : { pay: 0, done: false };
    }
    default: return { pay: 0, done: true };
  }
}

export function tick(w: World, a: Action, watches: Watch[]): Change[] {
  const changes: Change[] = [];
  for (const x of [...watches]) {
    const { pay, done } = step(w, a, x);
    if (pay) changes.push({ turn: a.turn, side: x.to, amount: pay, why: x.why });
    if (done) watches.splice(watches.indexOf(x), 1);
  }
  return changes;
}

export function expire(w: World, pending: Pending[]) {
  for (const p of [...pending]) {
    const holder = p.holder === null ? null : w.units.get(p.holder) ?? null;
    if ((p.until !== null && w.turn > p.until) || (holder && !alive(w, holder) && p.price.span === "aura")) pending.splice(pending.indexOf(p), 1);
  }
}
