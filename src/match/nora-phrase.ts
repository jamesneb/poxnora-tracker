import type { Count, Party, Test } from "./nora-rules.ts";

export const num = (m: RegExpMatchArray | null, i = 1) => (m ? Number(m[i]) : undefined);
export const singular = (w: string) => w.trim().replace(/ies$/, "y").replace(/(?<!s)s$/, "");

export function testOf(phrase: string): Test {
  const t: Test = {};
  if (/\b(friendly|your|owned)\b/.test(phrase)) t.side = "friendly";
  if (/\b(enemy|opposing)\b/.test(phrase)) t.side = "enemy";
  if (/\breal\b|non-summoned/.test(phrase)) t.real = true;
  if (/\brelic/.test(phrase)) t.kind = "relic";
  else if (/\bchampion/.test(phrase)) t.kind = "champion";
  if (/shares? a race/.test(phrase)) t.kin = true;
  if (/\bequipped\b/.test(phrase)) t.equipped = true;
  if (/\bsummoned\b/.test(phrase) && !/non-summoned/.test(phrase)) t.summoned = true;
  const traits = [...phrase.matchAll(/(?:race|class): ([a-z'-]+)/g)].map((m) => m[1]);
  const attack = phrase.match(/(attack: [a-z]+)/);
  const effect = phrase.match(/with (bloodied|[a-z]+ed)\b/);
  const within = num(phrase.match(/within (\d+) spaces?/));
  const minCost = num(phrase.match(/(?:costs|nora cost of) (\d+) or more/));
  if (attack) t.ability = attack[1];
  if (effect && !traits.length && !t.equipped) t.effect = effect[1];
  if (within !== undefined) t.within = within;
  if (minCost !== undefined) t.minCost = minCost;
  const rest = phrase.replace(/\b(each|every|friendly|enemy|opposing|real|non-summoned|non-illusion|champions?|relics?|units?|in play|with|that|the|a|an|this way|effected|affected|summoned|equipped)\b|,|race: .*|class: .*|within \d+ spaces?.*|(?:costs|nora cost of) \d+ or more.*/g, " ").trim();
  const settled = traits.length || t.ability || t.effect || t.kin || t.minCost !== undefined || t.summoned || t.equipped;
  if (!settled && rest && !/\bit\b/.test(rest)) traits.push(rest.split(" ").slice(0, 2).join(" "));
  if (traits.length) t.traits = traits.map(singular);
  return t;
}

export function countOf(phrase: string): Count {
  const facts: [RegExp, Count][] = [[/charge/, { fact: "charges" }], [/\bap\b/, { fact: "ap" }], [/font/, { fact: "fonts" }], [/globe/, { fact: "globes" }],
    [/vegetation|snow|ice\b/, { fact: "terrain" }], [/basic attack/, { fact: "attacks" }], [/hp lost/, { fact: "lifeLost" }], [/loses hp/, { fact: "hits" }]];
  return facts.find(([p]) => p.test(phrase))?.[1] ?? { test: testOf(phrase) };
}

export function partyBefore(clause: string): Party {
  const who = [...clause.matchAll(/\b(you|your opponent|opponents?|opposing player|the enemy|controller|that player|they|its owner|owner|the owner of this spell|this spell|this equipment's owner)\b/g)].map((m) => m[1]).at(-1);
  if (!who || who === "its owner" || who === "owner") return "owner";
  return who === "you" || who === "this spell" || who === "the owner of this spell" || who === "this equipment's owner" ? "self" : "enemy";
}
