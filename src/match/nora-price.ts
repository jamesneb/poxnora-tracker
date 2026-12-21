import { NORA_RULES, type Party, type Price, type Rule, type SpendKind } from "./nora-rules.ts";
import { inPlay, passes, type World } from "./nora-world.ts";
import type { Pending } from "./nora-watch.ts";
import { other, type Action, type Side, type Unit } from "./model.ts";

export type Spend = { turn: number; name: string; kind: SpendKind; cost: number; saved: number };
type Offer = { why: string; price: Price; side: Side; holder: Unit | null; pending?: Pending };

export const payerOf = (party: Party, side: Side): Side[] => (party === "both" ? [0, 1] : [party === "enemy" ? other(side) : side]);

export function rulesOn(w: World, u: Unit): [string, Rule][] {
  const own = u.uses.map((x) => [x.name, NORA_RULES.abilities[x.name] ?? (u.kind === "relic" ? NORA_RULES.cards[x.name] : undefined)] as const);
  const card = u.kind === "relic" ? [[u.name, NORA_RULES.cards[u.name]] as const] : [];
  const gear = (w.gear.get(u.id) ?? []).map((g) => [g.name, NORA_RULES.cards[g.name]] as const);
  const seen = new Set<string>();
  return [...own, ...card, ...gear].filter((x): x is [string, Rule] => x[1] !== undefined && !seen.has(x[0]) && !!seen.add(x[0]));
}

function offers(w: World, pending: Pending[]): Offer[] {
  const auras = inPlay(w).flatMap((u) => u.side === null ? [] : rulesOn(w, u).flatMap(([why, r]) => r.prices.filter((p) => p.span === "aura").map((price) => ({ why, price, side: u.side!, holder: u }))));
  const held = pending.map((p) => ({ why: p.why, price: p.price, side: p.side, holder: p.holder === null ? null : w.units.get(p.holder) ?? null, pending: p }));
  return [...auras, ...held];
}

function kindOf(a: Action, buyer: Unit | null): SpendKind | null {
  if (a.kind === "spell") return "spell";
  if (a.kind === "equip") return "equipment";
  if (a.kind === "deploy" && buyer && !buyer.summoned && (buyer.kind === "champion" || buyer.kind === "relic")) return buyer.kind;
  return null;
}

export function spendOf(a: Action, w: World, pending: Pending[]): Spend | null {
  const buyer = a.actor !== null && a.kind === "deploy" ? w.units.get(a.actor) ?? null : null;
  const kind = kindOf(a, buyer);
  if (!kind || a.side === null) return null;
  const used = new Set<string>();
  let change = 0;
  for (const o of offers(w, pending)) {
    if (used.has(o.why) || !o.price.kinds.includes(kind) || !payerOf(o.price.payer, o.side).includes(a.side)) continue;
    if (kind === "champion" && o.price.test && !passes(w, buyer, o.price.test, o.side, o.holder)) continue;
    if (o.holder !== null && o.holder === buyer) continue;
    used.add(o.why);
    change += o.price.n ?? Math.trunc(((o.price.share ?? 0) * a.cost) / 100);
    if (o.pending && o.price.span === "next") pending.splice(pending.indexOf(o.pending), 1);
  }
  const cost = Math.max(0, a.cost + change);
  return { turn: a.turn, name: buyer && (kind === "champion" || kind === "relic") ? buyer.name : a.name, kind, cost, saved: a.cost - cost };
}
