import type { EventOf, MatchEvent } from "./events.ts";
import { worth, type Action, type Kill, type Side, type Unit } from "./model.ts";
import type { State } from "./state.ts";

export type Scene = { state: State; action: Action; group: MatchEvent[]; turn: number; turnSide: Side | null; starting: boolean; granted: Set<number>; mover: number | null };

const DAMAGE = /^damage\.(.+)\.(standard|self)$/;
const OWN_COST = "loss_of_life";
const ATTACK = /^ability\.attack\.(hit|miss|criticalhit|criticalmiss)$/;
const EFFECT_EDGE = /^effect\.(?!noraglobe)/;
const FIRED = /^ability\.([^.]+)\.(activate|trigger)$/;
const SPRUNG = /^effect\.([^.]+)\.trigger$/;

const chosenBy = (s: Scene, unit: number) =>
  s.group.find((e): e is EventOf<"use"> => e.k === "use" && e.unit === unit && e.mode !== "passive" && s.state.units.get(unit)?.side === s.turnSide);
const spellIn = (s: Scene) => s.group.find((e): e is EventOf<"spell"> => e.k === "spell");

function spendAp(s: Scene, u: Unit, by: number) {
  const use = chosenBy(s, u.id);
  if (s.mover === u.id && !use) u.moved += by;
  else if (use) u[use.mode === "attack" ? "attacked" : "ability"] += by;
  else return void (u.drained += by);
  s.action.ap += by;
}

function gainAp(s: Scene, u: Unit, by: number) {
  if (!s.starting || u.side !== s.turnSide || s.granted.has(u.id)) return;
  s.granted.add(u.id);
  u.gained += by;
  if (u.ap < u.maxAp || by >= u.speed) return;
  u.capped += u.speed - by;
  u.cappedOn ??= s.turn;
}

/** The server gives the AP limit once, at deploy, as speed + 4. A later change of speed moves the limit too, without its own maxAp change. */
export function applyStat(s: Scene, e: EventOf<"stat">) {
  const u = s.state.units.get(e.unit);
  if (!u) return;
  if (!e.now) {
    if (e.stat === "speed" || e.stat === "maxAp") u.maxAp += e.by;
    if (e.stat === "speed") u.speed += e.by;
    if (e.stat === "hp") u.maxHp += e.by;
    return;
  }
  if (e.stat === "hp") u.hp += e.by;
  if (e.stat === "ap" || e.stat === "charges") s.action.shifts.push({ unit: u.id, stat: e.stat, by: e.by });
  if (e.stat !== "ap") return;
  u.ap += e.by;
  if (e.by < 0) spendAp(s, u, -e.by);
  else gainAp(s, u, e.by);
}

function applyDamage(s: Scene, e: EventOf<"log">, type: string) {
  const victim = s.state.units.get(e.args[1]?.unit ?? -1);
  const amount = Number(e.args[2]?.t);
  if (!victim || !Number.isFinite(amount)) return;
  const from = s.state.units.get(e.args[4]?.unit ?? -1) ?? null;
  const spell = spellIn(s);
  const own = type === OWN_COST;
  const side = from ? from.side : own ? null : spell ? s.state.sideOf(spell.owner) : null;
  const overkill = own ? 0 : Math.min(amount, Math.max(0, -victim.hp));
  victim.taken += amount;
  if (from && from.side === victim.side) from.friendly += amount;
  else if (from) {
    from.dealt += amount;
    from.overkill += overkill;
    from.firstDamage ??= s.turn;
  }
  s.action.hits.push({
    turn: s.turn, action: s.action.i, from: from?.id ?? null, side, to: victim.id, amount, type: own ? "life loss" : type,
    label: from?.name ?? (own ? "Own cost" : spell?.name ?? "Lasting effect"), overkill, hp: Math.max(0, victim.hp), line: from ? [[from.row, from.col], [victim.row, victim.col]] : null,
  });
}

function applyDeath(s: Scene, e: EventOf<"log">) {
  const victim = s.state.units.get(e.args[1]?.unit ?? -1);
  if (!victim || victim.died !== null) return;
  const by = s.state.units.get(e.args[3]?.unit ?? -1) ?? null;
  const spell = spellIn(s);
  victim.died = s.turn;
  const kill: Kill = {
    turn: s.turn, action: s.action.i, victim: victim.id, by: by?.id ?? null, side: by?.side ?? (spell ? s.state.sideOf(spell.owner) : null),
    label: by?.name ?? spell?.name ?? "Lasting effect", value: worth(victim), place: [victim.row, victim.col],
  };
  if (by && by.side !== victim.side) {
    by.kills++;
    by.killValue += kill.value;
  }
  s.action.kills.push(kill);
}

export function applyLog(s: Scene, e: EventOf<"log">) {
  s.action.lines.push(e.text);
  const first = s.state.units.get(e.args[1]?.unit ?? -1);
  const damage = e.key.match(DAMAGE);
  if (damage) return applyDamage(s, e, damage[1]);
  if (e.key.startsWith("death.")) return applyDeath(s, e);
  if (e.key.startsWith("heal.") && first) {
    const amount = Number(e.args[2]?.t) || 0;
    const from = s.state.units.get(e.args[4]?.unit ?? first.id) ?? null;
    first.healed += amount;
    if (from) from.healing += amount;
    return void s.action.heals.push({ turn: s.turn, action: s.action.i, from: from?.id ?? null, to: first.id, amount });
  }
  const swing = e.key.match(ATTACK);
  if (swing && first) {
    first.attacks++;
    if (swing[1] === "criticalhit") first.crits++;
    if (swing[1].endsWith("miss")) first.misses++;
    s.action.result ??= swing[1] === "criticalhit" ? "crit" : swing[1].endsWith("miss") ? "miss" : null;
    s.action.target ??= e.args[3]?.unit ?? null;
  }
  if (e.key.startsWith("effect.noraglobe.recover") && first) {
    first.globes++;
    const amount = Number(e.args[2]?.t);
    s.action.pickups.push({ turn: s.turn, unit: first.id, side: first.side, amount: Number.isFinite(amount) ? amount : null, place: [first.row, first.col] });
  }
  const fired = e.key.match(FIRED);
  if (fired && first) s.action.fired.push({ unit: first.id, name: fired[1], logged: true });
  const sprung = e.key.match(SPRUNG);
  if (sprung && e.args[1] && e.args[1].unit === undefined) s.action.fired.push({ unit: null, name: sprung[1], logged: true, side: s.state.sideOf(e.args[0]?.t ?? ""), about: e.args[1].t });
  if (EFFECT_EDGE.test(e.key) && first) s.action.notes.push({ unit: first.id, text: e.text, good: e.key.endsWith(".end") });
}

export function applyUse(s: Scene, e: EventOf<"use">) {
  const u = s.state.units.get(e.unit);
  if (!u) return;
  const use = u.uses.find((x) => x.name === e.ability) ?? { name: e.ability, mode: e.mode, chosen: 0, triggered: 0 };
  if (!u.uses.includes(use)) u.uses.push(use);
  use[e.mode !== "passive" && u.side === s.turnSide ? "chosen" : "triggered"]++;
  if (e.status === 1 && e.mode !== "attack") s.action.fired.push({ unit: u.id, name: e.ability, logged: false });
}
