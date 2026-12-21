import { CLOSE_FIGHT, ownedBy, skippedTurns, turnsToDamage, type Metrics, type Totals } from "./metrics.ts";
import { isFighter, spentAp, sum, worth, type Replay, type Unit } from "./model.ts";

export type Evidence = { turn: number; unit: number | null; text: string };
export type Finding = { id: string; tone: "fix" | "good"; title: string; detail: string; tip: string; weight: number; evidence: Evidence[] };
const HEALER = 30;
type Facts = { r: Replay; me: Totals; them: Totals; m: Metrics; mine: Unit[] };
type Rule = (f: Facts) => Finding | null;

const pct = (n: number | null) => `${Math.round((n ?? 0) * 100)}%`;
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const about = (u: Unit, text: string, turn = u.turn): Evidence => ({ turn, unit: u.id, text });
const top = <T>(list: T[], by: (t: T) => number, n = 5) => list.filter((t) => by(t) > 0).sort((a, b) => by(b) - by(a)).slice(0, n);

const skipped: Rule = ({ r }) => {
  const turns = skippedTurns(r);
  if (!turns.length) return null;
  return {
    id: "skipped", tone: "fix", weight: turns.length * 0.12, title: `You could have deployed on ${many(turns.length, "more turn")}`,
    detail: `A champion was ready and affordable, but none was deployed. Turns where the enemy had less than ${pct(CLOSE_FIGHT)} of your board value are left out.`,
    tip: "An early champion starts walking and fighting a turn sooner. Skip a deployment only when you are saving for something specific.",
    evidence: turns.map((t) => ({ turn: t.n, unit: null, text: `${t.bankEnd} nora left, with ${t.ready[0].name} (${t.ready[0].cost}) ready` })),
  };
};

const capped: Rule = ({ me, m, mine }) =>
  me.capped < 3 ? null : {
    id: "capped", tone: "fix", weight: (m.capped ?? 0) * 2, title: `${me.capped} AP was wasted on full champions`,
    detail: `They started a turn too close to their AP limit to receive all of their speed. That is ${pct(m.capped)} of the AP you should have had.`,
    tip: "Saving a few AP for a double attack is fine. Once a champion is near its limit, spend some: reposition, grant a buff or scout.",
    evidence: top(mine, (u) => u.capped).map((u) => about(u, `${u.name} lost ${u.capped} AP`, u.cappedOn ?? u.turn)),
  };

const idle: Rule = ({ r, m, mine }) => {
  const turns = r.turns.filter((t) => t.side === 0 && t.idle.length);
  const count = sum(turns, (t) => t.idle.length);
  return count < 2 ? null : {
    id: "idle", tone: "fix", weight: (m.idle ?? 0) * 1.5, title: `Champions stood idle ${many(count, "time")}`, detail: `${pct(m.idle)} of your champion turns passed without a move, attack or ability.`,
    tip: "Before ending a turn, check each champion once: a step toward a font, a globe or the next fight is usually worth it.",
    evidence: turns.flatMap((t) => t.idle.map((id) => ({ turn: t.n, unit: id, text: `${mine.find((u) => u.id === id)?.name ?? "A champion"} did nothing` }))),
  };
};

const friendly: Rule = ({ r, me, m, mine }) => {
  if (me.friendly < 8) return null;
  const hits = r.actions.flatMap((a) => a.hits).filter((h) => h.side === 0 && mine.some((u) => u.id === h.to));
  return {
    id: "friendly", tone: "fix", weight: (m.friendly ?? 0) * 2, title: `You dealt ${me.friendly} damage to your own units`, detail: `That is ${pct(m.friendly)} of all the damage your side dealt.`,
    tip: "Check the area of effect before ending a turn, and keep allies out of range of auras and blasts.",
    evidence: top(hits, (h) => h.amount).map((h) => ({ turn: h.turn, unit: h.to, text: `${h.label} hit ${mine.find((u) => u.id === h.to)?.name} for ${h.amount}` })),
  };
};

const overkill: Rule = ({ r, me, m }) =>
  me.overkill < 15 || (m.overkill ?? 0) < 0.08 ? null : {
    id: "overkill", tone: "fix", weight: (m.overkill ?? 0) * 1.2, title: `${me.overkill} damage went past the kill`, detail: `${pct(m.overkill)} of your damage landed on units that were already dead.`,
    tip: "Finish weak targets with your smallest attack that kills, and save the big hits for healthy ones.",
    evidence: top(r.actions.flatMap((a) => a.hits).filter((h) => h.side === 0), (h) => h.overkill).map((h) => ({ turn: h.turn, unit: h.from, text: `${h.label} used ${h.amount} damage where ${h.amount - h.overkill} was enough` })),
  };

const finishing: Rule = ({ m }) =>
  m.finish === null || m.finish >= 0.4 ? null : {
    id: "finish", tone: "fix", weight: 0.5 - m.finish, title: `Only ${pct(m.finish)} of damaged champions died the same turn`, detail: "A wounded champion still attacks at full strength on the next turn.",
    tip: "Pick one target per turn and commit to it. Attack a second one only when the first is dead or out of reach.", evidence: [],
  };

const slow: Rule = ({ r, mine }) => {
  const late = mine.filter((u) => u.turns >= 3 && u.healing < HEALER && (turnsToDamage(u) ?? u.turns) >= 4);
  return !late.length ? null : {
    id: "slow", tone: "fix", weight: late.length * 0.06, title: `${many(late.length, "champion")} took four or more turns to do damage`, detail: "Until then that nora was only buying movement.",
    tip: "Deploy closer to the fight when you hold a font or relic there, and send slower champions first.",
    evidence: late.map((u) => about(u, u.firstDamage === null ? `${u.name} never damaged an enemy` : `${u.name} arrived on turn ${u.turn} and first hit on turn ${u.firstDamage}`, u.firstDamage ?? r.turns.length)),
  };
};

const poorTrades: Rule = ({ mine }) => {
  const poor = mine.filter((u) => u.died !== null && worth(u) > 0 && u.killValue < u.cost * 0.5);
  return !poor.length ? null : {
    id: "trades", tone: "fix", weight: poor.length * 0.1, title: `${many(poor.length, "champion")} died without paying for itself`, detail: "Each destroyed less than half its own nora cost before dying.",
    tip: "Pull a badly hurt champion back behind a healthy one. The enemy then spends AP chasing it instead of killing it.",
    evidence: poor.map((u) => about(u, `${u.name} cost ${u.cost}, dealt ${u.dealt} damage and destroyed ${u.killValue} nora`, u.died ?? u.turn)),
  };
};

const unused: Rule = ({ mine }) => {
  const evidence = mine.filter((u) => u.turns >= 3).flatMap((u) => {
    const names = u.uses.filter((x) => x.mode === "active" && x.chosen === 0).map((x) => x.name);
    return names.length ? [about(u, `${u.name}: ${names.join(", ")}`, u.died ?? u.turn)] : [];
  });
  return evidence.length < 2 ? null : {
    id: "unused", tone: "fix", weight: 0.05, title: "Abilities you never used", detail: "These were available for at least three of your turns.", tip: "Some are situational. Check whether any of them would have changed a key turn.", evidence,
  };
};

const tradeLead: Rule = ({ me, m }) =>
  (m.tradeShare ?? 0) < 0.6 ? null : {
    id: "lead", tone: "good", weight: m.tradeShare ?? 0, title: `You won the trades ${me.killValue} to ${me.lostValue} nora`, detail: `You destroyed ${many(me.kills, "unit")} and lost ${me.lost}.`, tip: "", evidence: [],
  };

const carry: Rule = ({ mine, me }) => {
  const best = top(mine, (u) => u.dealt, 1)[0];
  return !best || me.damage < 40 ? null : {
    id: "carry", tone: "good", weight: best.dealt / me.damage, title: `${best.name} led with ${best.dealt} damage and ${many(best.kills, "kill")}`,
    detail: `${pct(best.dealt / me.damage)} of your damage, at ${(best.dealt / Math.max(1, spentAp(best))).toFixed(1)} per AP.`, tip: "", evidence: [about(best, `Arrived on turn ${best.turn}`)],
  };
};

const globes: Rule = ({ me, them }) =>
  me.globes < 3 || me.globes < them.globes * 2 ? null : { id: "globes", tone: "good", weight: 0.3, title: `You took ${me.globes} nora globes to their ${them.globes}`, detail: "Globes turn kills into the next deployment.", tip: "", evidence: [] };

const RULES: Rule[] = [skipped, capped, idle, friendly, overkill, finishing, slow, poorTrades, unused, tradeLead, carry, globes];

export function coach(r: Replay, me: Totals, them: Totals, m: Metrics): Finding[] {
  const facts: Facts = { r, me, them, m, mine: ownedBy(r, 0).filter(isFighter) };
  return RULES.flatMap((rule) => rule(facts) ?? []).sort((a, b) => b.weight - a.weight);
}
