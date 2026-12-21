import { NORA_RULES, type Rule, type Term } from "./nora-rules.ts";
import { countOf, inPlay, passes, type World } from "./nora-world.ts";
import { payerOf, rulesOn, spendOf, type Spend } from "./nora-price.ts";
import type { Change, Pending, Watch } from "./nora-watch.ts";
import { other, type Action, type Side, type Unit } from "./model.ts";

export type { Change, Spend };
export type Bank = (side: Side) => number;
export type Effects = { changes: Change[]; spends: Spend[]; unknown: { side: Side; name: string }[]; transfigured: Side[]; watches: Watch[]; pending: Pending[] };
type About = { name: string; cost: number; side: Side };
type Ctx = { w: World; a: Action; side: Side; holder: Unit | null; card: number | null; why: string; bank: Bank; fx: Effects; about?: About };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const INDEX = new Map(Object.keys({ ...NORA_RULES.cards, ...NORA_RULES.abilities }).map((k) => [norm(k), k]));
const ruleNamed = (name: string) => NORA_RULES.abilities[name] ?? NORA_RULES.cards[name];

function subjectOf(t: Term, c: Ctx): Unit | null {
  const victim = c.a.kills.map((k) => c.w.units.get(k.victim)).find((u) => u && u !== c.holder) ?? null;
  if (t.subject === "victim") return victim ?? c.w.all.find((u) => u.left === c.a.turn && u !== c.holder && u.side === c.side) ?? null;
  if (t.subject === "target") return c.w.units.get(c.a.target ?? c.a.marks.find((m) => m.on)?.unit ?? -1) ?? victim;
  return c.holder;
}

function damageOf(t: Term, c: Ctx, subject: Unit | null): number {
  if (subject && subject.side === c.side && t.subject === "target") return c.a.hits.filter((h) => h.to === subject.id).reduce((n, h) => n + h.amount, 0);
  const enemy = (to: number) => c.w.units.get(to)?.side === other(c.side);
  return c.a.hits.filter((h) => enemy(h.to) && (c.holder === null || c.card !== null ? h.side === c.side : h.from === c.holder.id)).reduce((n, h) => n + h.amount - h.overkill, 0);
}

function amountOf(t: Term, c: Ctx, subject: Unit | null): number | null {
  const raw = t.per ? countOf(c.w, t.per, c.a, c.side, c.holder ?? subject) : 1;
  if (raw === null) return null;
  const count = t.perMax !== undefined ? Math.min(raw, t.perMax) : raw;
  if (t.share !== undefined) {
    const share = Math.min(t.share * (t.per ? count : 1), t.maxShare ?? Infinity);
    const basis = t.of === "damage" ? damageOf(t, c, subject) : t.of === "spellCost" ? c.a.cost : t.of === "gear" ? (c.w.gear.get(subject?.id ?? -1) ?? []).reduce((n, g) => n + g.cost, 0)
      : t.subject === "self" && c.card !== null ? c.card : subject?.cost ?? c.about?.cost ?? null;
    if (basis === null) return null;
    return Math.min(Math.floor((share * basis) / 100), t.max ?? Infinity);
  }
  return Math.min((t.base ?? 0) + (t.n ?? 0) * count, t.max ?? Infinity);
}

function runTerm(t: Term, c: Ctx) {
  const subject = subjectOf(t, c);
  if (t.subject !== "self" && !subject && !c.about && (t.if || t.share !== undefined || t.when === "ends" || t.when === "dies")) return void c.fx.unknown.push({ side: c.side, name: c.why });
  if (!passes(c.w, subject, t.if, c.side, c.holder) || (t.unless && passes(c.w, subject, t.unless, c.side, c.holder))) return;
  if (t.outnumbered && inPlay(c.w).filter((u) => u.kind === "champion" && u.side === other(c.side)).length <= inPlay(c.w).filter((u) => u.kind === "champion" && u.side === c.side).length) return;
  const to: Side[] = t.to === "owner" ? [subject?.side ?? c.about?.side ?? c.side] : payerOf(t.to, c.side);
  if (t.all) return to.forEach((s) => c.fx.changes.push({ turn: c.a.turn, side: s, amount: -c.bank(s), why: c.why }));
  const amount = amountOf(t, c, subject);
  if (amount === null) return void c.fx.unknown.push({ side: c.side, name: c.why });
  if (t.when !== "now") {
    const effects = c.a.marks.filter((m) => m.on && m.unit === subject?.id).map((m) => m.effect);
    const unit = t.when === "attacks" || t.when === "gone" ? c.holder?.id ?? null : subject?.id ?? null;
    return void c.fx.watches.push({ side: c.side, to: to[0], why: c.why, term: t, unit, effects, until: c.a.turn + Math.max(0, (t.turns ?? 99) - 1), amount, tally: 0 });
  }
  if (t.take) {
    const sure = c.side === 0 && c.a.nora > 0;
    const took = sure ? Math.min(amount, c.a.nora) : Math.min(amount, c.bank(other(c.side)));
    c.fx.changes.push({ turn: c.a.turn, side: c.side, amount: took, why: c.why }, { turn: c.a.turn, side: other(c.side), amount: -took, why: c.why, sure });
    return;
  }
  for (const s of to) if (amount) c.fx.changes.push({ turn: c.a.turn, side: s, amount, why: c.why });
}

function runRule(rule: Rule, c: Ctx) {
  rule.terms.filter((t) => t.when !== "hit").forEach((t) => runTerm(t, c));
  for (const price of rule.prices) if (price.span !== "aura") c.fx.pending.push({ side: c.side, price, why: c.why, until: price.span === "next" ? null : c.a.turn + price.span - 1, holder: c.holder?.id ?? null });
}

function sprung(a: Action, c: Omit<Ctx, "side" | "why" | "about" | "holder" | "card">) {
  for (const f of a.fired) {
    const name = f.unit === null ? INDEX.get(norm(f.name)) : undefined;
    const rule = name ? NORA_RULES.cards[name] : undefined;
    if (!rule || f.side === null || f.side === undefined || !f.about) continue;
    const about = { name: f.about, cost: NORA_RULES.champions[f.about]?.c ?? 0, side: f.side };
    runRule(rule, { ...c, side: other(f.side), holder: null, card: null, why: name!, about });
  }
}

function landed(a: Action, c: Omit<Ctx, "side" | "why" | "about" | "holder" | "card">) {
  const actor = a.actor === null ? undefined : c.w.units.get(a.actor);
  if (a.kind !== "attack" || a.result === "miss" || !actor || actor.side === null || !a.hits.some((h) => c.w.units.get(h.to)?.side === other(actor.side!))) return;
  for (const [why, rule] of rulesOn(c.w, actor)) for (const t of rule.terms) if (t.when === "hit") runTerm({ ...t, when: "now" }, { ...c, side: actor.side, holder: actor, card: null, why });
}

function firedRules(a: Action, w: World): [Unit, string, Rule | undefined][] {
  const named = new Set(a.fired.filter((f) => !f.logged).map((f) => f.unit));
  return a.fired.filter((f) => f.unit !== null && (!f.logged || !named.has(f.unit))).flatMap((f) => {
    const u = w.units.get(f.unit!);
    if (!u || u.side === null) return [];
    const name = f.logged ? u.uses.find((x) => norm(x.name) === norm(f.name))?.name ?? INDEX.get(norm(f.name)) ?? f.name : f.name;
    return [[u, name, ruleNamed(name)] as [Unit, string, Rule | undefined]];
  });
}

export function effectsOf(a: Action, w: World, bank: Bank, pending: Pending[]): Effects {
  const fx: Effects = { changes: [], spends: [], unknown: [], transfigured: [], watches: [], pending: [] };
  const spend = spendOf(a, w, pending);
  if (spend) fx.spends.push(spend);
  const card = spend && (spend.kind === "spell" || spend.kind === "equipment") ? NORA_RULES.cards[spend.name] : undefined;
  const holder = a.kind === "equip" && a.actor !== null ? w.units.get(a.actor) ?? null : null;
  if (card && a.side !== null) runRule(card, { w, a, side: a.side, holder, card: a.cost, why: spend!.name, bank, fx });
  sprung(a, { w, a, bank, fx });
  landed(a, { w, a, bank, fx });
  for (const [u, name, rule] of firedRules(a, w)) {
    if (norm(name) === "transfigure" && u.kind === "shrine") fx.transfigured.push(u.side!);
    else if (rule) runRule(rule, { w, a, side: u.side!, holder: u, card: null, why: name, bank, fx });
  }
  return fx;
}
