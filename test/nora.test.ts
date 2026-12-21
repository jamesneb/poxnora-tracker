import { test } from "node:test";
import assert from "node:assert/strict";
import { analyze } from "../src/match/analyze.ts";
import { START } from "../src/match/nora.ts";
import { NORA_RULES } from "../src/match/nora-rules.ts";
import { readRule } from "../src/match/nora-text.ts";
import { recorded } from "./match-fixture.ts";

const match = analyze(recorded());
const [mine, theirs] = match.nora!;
const first = (text: string) => readRule(text)!.terms[0];

test("the player who goes second starts with more nora", () => {
  assert.equal(match.first, 1);
  assert.equal(theirs.start, START.first);
  assert.equal(mine.start, START.second);
  assert.ok(START.second > START.first);
});

test("worked out from the board alone, your bank matches the real one", () => {
  const real = match.turns.filter((t) => t.side === 0).map((t) => t.bankEnd);
  const worked = mine.turns.filter((_, i) => match.turns[i].side === 0).map((t) => t.bank);
  assert.equal(worked.at(-1), real.at(-1));
  assert.ok(worked.filter((n, i) => n === real[i]).length >= real.length - 1);
});

test("their nora counts the cards they played and the nora your thief took", () => {
  assert.ok(theirs.spends.length > 5);
  assert.ok(theirs.spends.every((s) => s.cost >= 0));
  assert.deepEqual(theirs.changes.filter((c) => c.why === "Nora Thief").map((c) => c.amount), [-15, -15]);
  assert.ok(theirs.turns.every((t) => t.bank >= 0));
  assert.deepEqual(theirs.unknown, []);
});

test("card text with a condition, a count and a cap becomes a rule", () => {
  const dragons = first("Target champion is Awestruck and Distracted for 6 turns.  For every friendly champion with Race: Dragon, you are refunded 3 nora, to a maximum of 15.");
  assert.deepEqual([dragons.n, dragons.max, dragons.per], [3, 15, { test: { side: "friendly", kind: "champion", traits: ["dragon"] } }]);
  const paladin = first("Target champion gains Flame Armor, Fire Aura 3 and Brand.  If the target is a Paladin, you are refunded 10 nora.");
  assert.deepEqual([paladin.n, paladin.subject, paladin.if], [10, "target", { traits: ["paladin"] }]);
  const spirit = first("When this unit is destroyed, you gain 5% of its nora cost for each real friendly champion that shares a race with it, to a maximum of 20%.");
  assert.deepEqual([spirit.share, spirit.maxShare, spirit.subject], [5, 20, "self"]);
});

test("card text that pays later becomes a rule that waits", () => {
  assert.equal(first("Target champion gains Vulnerability: Fire for 6 turns.  If this effect leaves play before the champion is destroyed, you gain 25 nora.").when, "ends");
  assert.equal(first("Target champion gains +2 DMG for 6 turns.  If the unit is destroyed while this effect is active, you gain 20 nora.").when, "dies");
  assert.deepEqual(first("For 4 turns, you gain 10 nora for each successful basic attack made by enemy champions.").when, "during");
  const hammer = first("This champion gains Ethereal Hammer. After 6 turns, this equipment is returned to the runedock and its nora cost is refunded.");
  assert.deepEqual([hammer.when, hammer.turns, hammer.share], ["later", 6, 100]);
});

test("card text that changes prices or every gain becomes a price or a flow", () => {
  const next = readRule("This unit loses 20 health. The next spell you cast this turn has its Nora cost reduced by 20.")!.prices[0];
  assert.deepEqual([next.kinds, next.n, next.span], [["spell"], -20, "next"]);
  const aegis = readRule("When an opposing spell is successfully cast, opposing spells cost 5 additional nora for 5 turns.")!.prices[0];
  assert.deepEqual([aegis.payer, aegis.n, aegis.span], ["enemy", 5, 5]);
  assert.deepEqual(readRule("Whenever a player's spell, relic, or ability generates nora, the other player gains an equal amount.")!.flows, [{ kind: "mirror" }]);
});

test("text that mentions nora without changing it gives no rule", () => {
  const forage = readRule("This unit gains 2 AP when it captures a nora globe.");
  assert.deepEqual([forage?.terms, forage?.prices, forage?.flows], [[], [], []]);
  assert.equal(NORA_RULES.abilities["Forage"], undefined);
});

test("a trap that goes off costs the victim its rune and refunds what the card says", () => {
  const refute = NORA_RULES.cards["Refute"]!.terms.map((t) => [t.to, t.share]);
  assert.deepEqual(refute, [["enemy", -100], ["enemy", 50]]);
  assert.ok((NORA_RULES.champions["Elven Artisan"]?.c ?? 0) > 0);
});
