import { test } from "node:test";
import assert from "node:assert/strict";
import { analyze, digestOf, withoutHidden } from "../src/match/analyze.ts";
import { championTable, usualMetrics } from "../src/match/career.ts";
import { matchId, startOf, type MatchEvent, type MatchFile } from "../src/match/events.ts";
import { replay } from "../src/match/replay.ts";
import { readFields, int } from "../src/wire/protobuf.ts";
import { frames, recorded, words } from "./match-fixture.ts";

const file = recorded();
const match = analyze(file);
const named = (name: string) => match.units.filter((u) => u.name === name && u.side === 0)[0];

test("negative numbers are read as negative", () => {
  const minusThree = Buffer.from([0x10, 0xfd, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x01]);
  assert.equal(int(readFields(minusThree)._unsafeUnwrap(), 2), -3);
  assert.equal(int(readFields(Buffer.from([0x10, 0xac, 0x02]))._unsafeUnwrap(), 2), 300);
});

test("the result, players and length of a real match", () => {
  assert.deepEqual([match.winner, match.over, match.partial, match.rejoined, match.turns.length], [0, true, false, false, 34]);
  assert.deepEqual(match.players, [{ name: "Bot7696", faction: "Shattered Peaks", side: 1 }, { name: "ImbaGosu", faction: "K'thir Forest", side: 0 }]);
  assert.equal(Date.parse(startOf(file.id)), file.events[0].at);
  assert.equal(matchId(file.events[0].at), file.id);
});

test("every unit that died is out of health, and every other one is not", () => {
  for (const u of match.units.filter((x) => x.maxHp > 0)) assert.equal(u.hp <= 0, u.died !== null, `${u.name} #${u.id} has ${u.hp}`);
});

test("nobody spends AP they do not have, and what is left adds up", () => {
  for (const t of match.turns) for (const p of t.board) assert.ok(p.ap >= 0, `turn ${t.n}, unit ${p.unit}: ${p.ap} AP`);
  for (const u of match.units.filter((x) => x.kind === "champion")) assert.ok(u.ap >= u.gained - u.moved - u.attacked - u.ability - u.drained, u.name);
});

test("a deployed unit carries its card's defense and minimum range", () => {
  const card = (name: string) => file.events.find((e) => e.k === "deploy" && e.name === name);
  const pick = (name: string) => { const e = card(name); return e?.k === "deploy" ? [e.defense, e.minRange, e.range] : null; };
  assert.deepEqual(pick("Faeguard Nullbeast"), [2, 1, 1]);
  assert.deepEqual(pick("Moga Slinger"), [0, 5, 6]);
});

test("a champion's AP limit follows its speed", () => {
  const inspector = named("Aurora Inspector");
  assert.deepEqual([inspector.speed, inspector.maxAp], [7, 11]);
  const sped = file.events.filter((e) => e.k === "stat" && !e.now && e.stat === "maxAp").map((e) => (e.k === "stat" ? e.unit : -1));
  for (const u of match.units.filter((x) => x.kind === "champion" && !sped.includes(x.id))) assert.equal(u.maxAp, u.speed + 4, `${u.name} #${u.id}`);
});

test("the nora bank never goes below zero, and income minus spending is what is left", () => {
  for (const t of match.turns) assert.ok(t.bankStart >= 0 && t.bankEnd >= 0);
  const income = match.income.reduce((n, i) => n + i.amount, 0);
  const spent = match.turns.reduce((n, t) => n + t.spent, 0);
  assert.equal(income - spent, file.events.reduce((n, e) => n + (e.k === "nora" ? e.by : 0), 0));
});

test("damage dealt to each side matches the damage in the game's own log", () => {
  const logged = file.events.flatMap((e) => (e.k === "log" && e.key.startsWith("damage.") ? [Number(e.args[2].t)] : [])).reduce((a, b) => a + b, 0);
  assert.equal(match.units.reduce((n, u) => n + u.taken, 0), logged);
});

test("kills go to whoever made them, including a spell", () => {
  assert.deepEqual([named("Archer Commander").kills, named("Pox Harbinger").kills], [7, 2]);
  const bySpell = match.actions.flatMap((a) => a.kills).find((k) => k.turn === 26);
  assert.deepEqual([bySpell?.label, bySpell?.side, bySpell?.by], ["Grimlic's Bane", 0, null]);
});

test("a champion that split into others leaves play when it does, not when it arrived", () => {
  const team = match.units.find((u) => u.name === "Moga Assault Team");
  assert.deepEqual([team?.turn, team?.died, team?.left], [15, null, 19]);
});

test("summoned units have no nora value", () => {
  for (const u of match.units.filter((x) => /^Moga (Axeman|Shieldman|Crossbowman)$/.test(x.name))) assert.ok(u.summoned && u.cost === 0);
});

test("advice names real turns", () => {
  const skipped = match.coach.find((f) => f.id === "skipped");
  assert.deepEqual(skipped?.evidence.map((e) => e.turn), [6, 8]);
  for (const e of match.coach.flatMap((f) => f.evidence)) assert.ok(e.turn >= 1 && e.turn <= 34, e.text);
  assert.ok(!match.coach.some((f) => f.id === "slow" && f.evidence.some((e) => /Elven Page/.test(e.text))));
});

test("a match still being played can be read at every moment", () => {
  for (let n = 1; n < frames.length; n += 7) {
    const part = analyze(recorded(frames.slice(0, n)));
    assert.equal(part.over, false);
    for (const metric of Object.values(part.metrics[0])) assert.ok(metric === null || Number.isFinite(metric));
  }
});

test("joining halfway gives nothing rather than something wrong", () => {
  assert.throws(() => recorded(frames.slice(40)));
});

test("an enemy's steps in stealth stay hidden until the match is over", () => {
  const at = { at: 1, g: 900 };
  const unit = file.events.find((e) => e.k === "deploy" && e.owner === "Bot7696" && e.kind === "champion");
  assert.ok(unit?.k === "deploy");
  const step: MatchEvent = { k: "move", unit: unit.unit, from: [1, 1], to: [1, 2], walked: true, ...at };
  const stealth = { k: "effect", unit: unit.unit, effect: 9999, name: "Stealth", good: true, category: 8, turns: 2, ...at } as const;
  const live: MatchFile = { ...file, over: false, events: [unit, step, stealth, step, { k: "uneffect", unit: unit.unit, effect: 9999, ...at }, step] };
  assert.equal(withoutHidden(live).events.filter((e) => e.k === "move").length, 2);
  assert.equal(replay(live).units[0].steps, 3);
});

test("every deployed unit carries the size the server gave it", () => {
  const sizes = new Map(file.events.flatMap((e) => (e.k === "deploy" ? [[e.name, e.size] as const] : [])));
  assert.deepEqual(["Cyclops Mauler", "Moga Assault Team", "Shrine", "Moga Scout", "Archery Bale"].map((n) => sizes.get(n)), [2, 2, 2, 1, 1]);
});

test("abilities keep the rank the server gave them, and lost abilities are recorded", () => {
  const ranked = file.events.filter((e) => (e.k === "gain" || e.k === "use") && e.rank);
  assert.ok(ranked.length > 100, `${ranked.length} ranked`);
  assert.ok(file.events.some((e) => e.k === "lose" && e.abilities.includes("Shrine Mulligan")));
});

test("the ground and what lies on it come from the server: terrain at the start, globes where they drop until taken", () => {
  const ground = file.events.filter((e) => e.k === "ground");
  assert.ok(ground.length > 200 && ground.every((e) => e.flags >= 0), `${ground.length} squares`);
  const globes = file.events.filter((e) => e.k === "place" && /Nora Globe/.test(e.name));
  const taken = new Set(file.events.flatMap((e) => (e.k === "unplace" ? [e.effect] : [])));
  assert.deepEqual([globes.length, globes.filter((g) => g.k === "place" && taken.has(g.effect)).length], [15, 14]);
  assert.ok(globes.every((g) => g.k === "place" && g.row >= 0 && g.col >= 0));
});

test("words the game does not explain still read as words", () => {
  assert.equal(words.sentence("ability.ArcheryBale.activate", ["ImbaGosu"]), "Archery Bale: ImbaGosu");
  assert.ok(!file.events.some((e) => e.k === "log" && /[<>{}]|\.name\./.test(e.text)));
});

test("averages wait for three finished matches", () => {
  const one = digestOf(match);
  const many = [4, 3, 2].map((n) => ({ ...one, id: `${n}`, startedAt: one.startedAt - n }));
  assert.equal(usualMetrics([one], one.startedAt + 1).metrics, null);
  assert.equal(usualMetrics(many, one.startedAt).metrics?.skipped, 2);
  const archer = championTable(many).find((c) => c.name === "Archer Commander");
  assert.deepEqual([archer?.matches, archer?.wins, archer?.kills, archer?.deaths, archer?.dealt], [3, 3, 21, 0, 229]);
});
