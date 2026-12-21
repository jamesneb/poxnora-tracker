import { isFighter, other, spentAp, sum, worth, type Replay, type Side, type Unit } from "./model.ts";

export type Totals = {
  damage: number; friendly: number; overkill: number; healing: number; kills: number; killValue: number; lost: number; lostValue: number;
  moved: number; attacked: number; ability: number; capped: number; gained: number; steps: number; deployed: number; noraSpent: number;
  attacks: number; crits: number; misses: number; globes: number; fontTurns: number; spells: number; shrineHp: number; shrineMax: number;
};
export type MetricId = (typeof METRICS)[number]["id"];
export type Metrics = Record<MetricId, number | null>;

export const METRICS = [
  { id: "damagePerAp", group: "AP", label: "Damage per AP", format: "one", better: "up", help: "Damage dealt to the enemy for every AP spent on moving, attacking and abilities." },
  { id: "attackShare", group: "AP", label: "AP spent attacking", format: "pct", better: "up", help: "Share of spent AP that went on attacks. A low share means champions are mostly walking." },
  { id: "capped", group: "AP", label: "AP wasted at the cap", format: "pct", better: "down", help: "AP a champion should have received at the start of a turn but didn't, because it was already full." },
  { id: "idle", group: "AP", label: "Idle champion turns", format: "pct", better: "down", help: "Turns in which a champion that could act did nothing. Stunned, paralyzed and frozen champions are left out." },
  { id: "firstHit", group: "Tempo", label: "Turns until first damage", format: "one", better: "down", help: "The average number of its owner's turns between a champion arriving and first damaging an enemy." },
  { id: "damagePerNora", group: "Nora", label: "Damage per nora", format: "two", better: "up", help: "Damage dealt to the enemy for each nora of champions, relics, spells and equipment played." },
  { id: "tradeShare", group: "Nora", label: "Share of trades won", format: "pct", better: "up", help: "Of all the nora destroyed on both sides, how much was the other player's." },
  { id: "unspent", group: "Nora", label: "Nora left at end of turn", format: "int", better: "down", help: "The average nora still in the bank when the player ended a turn. Only known for you." },
  { id: "skipped", group: "Nora", label: "Skipped deployments", format: "int", better: "down", help: "Turns without a new champion although one was ready and affordable, while the fight was still close. Only known for you." },
  { id: "globeShare", group: "Nora", label: "Nora globes taken", format: "pct", better: "up", help: "Share of the collected nora globes that this player took." },
  { id: "finish", group: "Focus", label: "Finishing rate", format: "pct", better: "up", help: "Of the enemy champions damaged in a turn, how many died in that same turn. Spreading damage around lowers it." },
  { id: "overkill", group: "Focus", label: "Damage wasted on overkill", format: "pct", better: "down", help: "Damage beyond what was needed to kill." },
  { id: "friendly", group: "Focus", label: "Damage to own side", format: "pct", better: "down", help: "Share of all damage dealt that hit the player's own units." },
  { id: "retaliation", group: "Focus", label: "Damage taken on own turn", format: "pct", better: "down", help: "Share of damage taken from the enemy during the player's own turn, such as damage shields and counterattacks." },
] as const;

const ratio = (a: number, b: number) => (b > 0 ? a / b : null);
export const ownedBy = (r: Replay, side: Side) => r.units.filter((u) => u.side === side);
const hitsOn = (r: Replay) => r.actions.flatMap((a) => a.hits);

export function totalsOf(r: Replay, side: Side): Totals {
  const units = ownedBy(r, side);
  const from = hitsOn(r).filter((h) => h.side === side);
  const sideOf = new Map(r.units.map((u) => [u.id, u.side]));
  const foes = from.filter((h) => sideOf.get(h.to) !== side);
  const kills = r.actions.flatMap((a) => a.kills);
  const dead = kills.filter((k) => sideOf.get(k.victim) === side);
  const won = kills.filter((k) => sideOf.get(k.victim) === other(side) && r.units.find((u) => u.id === k.victim)?.kind !== "shrine");
  const fallen = dead.filter((k) => r.units.find((u) => u.id === k.victim)?.kind !== "shrine");
  const played = r.actions.filter((a) => a.side === side && (a.kind === "spell" || a.kind === "equip"));
  const shrine = units.find((u) => u.kind === "shrine");
  return {
    damage: sum(foes, (h) => h.amount), friendly: sum(from, (h) => h.amount) - sum(foes, (h) => h.amount), overkill: sum(foes, (h) => h.overkill),
    healing: sum(units, (u) => u.healing), kills: won.length, killValue: sum(won, (k) => k.value), lost: fallen.length, lostValue: sum(fallen, (k) => k.value),
    moved: sum(units, (u) => u.moved), attacked: sum(units, (u) => u.attacked), ability: sum(units, (u) => u.ability), capped: sum(units, (u) => u.capped),
    gained: sum(units, (u) => u.gained), steps: sum(units, (u) => u.steps), deployed: units.filter((u) => isFighter(u) && !u.summoned).length,
    noraSpent: sum(units, worth) + sum(played, (a) => a.cost), attacks: sum(units, (u) => u.attacks), crits: sum(units, (u) => u.crits), misses: sum(units, (u) => u.misses),
    globes: sum(units, (u) => u.globes), fontTurns: sum(r.turns.filter((t) => t.side === side), (t) => t.fonts[side]), spells: played.filter((a) => a.kind === "spell").length,
    shrineHp: Math.max(0, shrine?.hp ?? 0), shrineMax: shrine?.maxHp ?? 0,
  };
}

export const CLOSE_FIGHT = 0.25;
export const skippedTurns = (r: Replay) => r.turns.filter((t) => t.ready.length > 0 && (t.value[1] >= t.value[0] * CLOSE_FIGHT));
export const turnsToDamage = (u: Unit) => (u.firstDamage === null ? null : Math.max(1, Math.round((u.firstDamage - u.turn) / 2)));

function finishing(r: Replay, side: Side) {
  const fighters = new Set(r.units.filter((u) => isFighter(u) && u.side === other(side)).map((u) => u.id));
  const own = new Set(r.turns.filter((t) => t.side === side).map((t) => t.n));
  const hurt = new Set(hitsOn(r).filter((h) => h.side === side && own.has(h.turn) && fighters.has(h.to)).map((h) => `${h.turn}:${h.to}`));
  const died = r.actions.flatMap((a) => a.kills).filter((k) => hurt.has(`${k.turn}:${k.victim}`));
  return { hurt: hurt.size, died: died.length };
}

export function metricsOf(r: Replay, side: Side, me: Totals, them: Totals): Metrics {
  const fighters = ownedBy(r, side).filter(isFighter);
  const first = fighters.flatMap((u) => turnsToDamage(u) ?? []);
  const own = r.turns.filter((t) => t.side === side);
  const taken = hitsOn(r).filter((h) => h.side === other(side) && fighters.some((u) => u.id === h.to));
  const { hurt, died } = finishing(r, side);
  const used = sum(fighters, spentAp);
  const banked = own.filter((t) => t.seconds > 0 && t.n !== r.turns.at(-1)?.n);
  return {
    damagePerAp: ratio(me.damage, used), attackShare: ratio(me.attacked, used), capped: ratio(me.capped, me.gained + me.capped),
    idle: ratio(sum(fighters, (u) => u.idle), sum(fighters, (u) => u.turns)), firstHit: ratio(sum(first, (n) => n), first.length),
    damagePerNora: ratio(me.damage, me.noraSpent), tradeShare: ratio(me.killValue, me.killValue + me.lostValue),
    unspent: side === 0 ? ratio(sum(banked, (t) => t.bankEnd), banked.length) : null, skipped: side === 0 ? skippedTurns(r).length : null,
    globeShare: ratio(me.globes, me.globes + them.globes), finish: ratio(died, hurt), overkill: ratio(me.overkill, me.damage),
    friendly: ratio(me.friendly, me.damage + me.friendly),
    retaliation: ratio(sum(taken.filter((h) => own.some((t) => t.n === h.turn)), (h) => h.amount), sum(taken, (h) => h.amount)),
  };
}
