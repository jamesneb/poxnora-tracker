import { readFile, writeFile } from "node:fs/promises";
import { errAsync, okAsync, Result, ResultAsync } from "neverthrow";
import { z } from "zod";
import type { NoraRules, Rule } from "../src/match/nora-rules.ts";
import { grantedIn, plain, readRule } from "../src/match/nora-text.ts";

const FEED = "https://www.poxnora.com/api/feed.do?t=json";
const OUT = new URL("../src/match/nora-rules.json", import.meta.url);
const CHANGES = /(gain|gains|lose|loses|refunded|recover|receive|steal\w*|drain\w*) (up to )?(\d+%?|all) [^.]{0,30}nora|nora equal to|nora (refund|is refunded)|costs? \d+%? (less|more|additional) nora|nora cost[^.]{0,30}(refund|reduc|increas)/i;

const Ability = z.object({ name: z.string(), shortDescription: z.string().nullish() });
const Card = z.object({ name: z.string(), description: z.string().nullish() });
const Feed = z.object({
  champs: z.array(z.object({ name: z.string(), noraCost: z.number().nullish(), races: z.array(z.string()), classes: z.array(z.string()), startingAbilities: z.array(Ability).nullish(), abilitySets: z.array(z.object({ abilities: z.array(Ability) })).nullish() })),
  spells: z.array(Card), relics: z.array(Card), equips: z.array(Card),
});

const source = process.argv[2];
const read = source
  ? ResultAsync.fromPromise(readFile(source, "utf8"), (e) => `cannot read ${source}: ${e}`)
  : ResultAsync.fromPromise(fetch(FEED).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`)))), (e) => `cannot fetch the rune feed: ${e}`);

const empty = (r: Rule) => !r.terms.length && !r.prices.length && !r.flows.length;

function file(rules: NoraRules, into: Record<string, Rule>, name: string, text: string) {
  const rule = readRule(text);
  if (rule && !empty(rule)) into[name] = rule;
  else if (CHANGES.test(plain(text).replace(/\([^()]*\)/g, ""))) rules.unread[name] = plain(text);
  for (const [granted, body] of grantedIn(text)) if (!rules.abilities[granted]) file(rules, rules.abilities, granted, body);
}

const build = (feed: z.infer<typeof Feed>): NoraRules => {
  const rules: NoraRules = { abilities: {}, cards: {}, champions: {}, unread: {} };
  for (const c of feed.champs) {
    rules.champions[c.name.trim()] = { t: [...c.races, ...c.classes].map((k) => k.toLowerCase()), c: c.noraCost ?? 0 };
    for (const a of [...(c.startingAbilities ?? []), ...(c.abilitySets ?? []).flatMap((s) => s.abilities)]) file(rules, rules.abilities, a.name.trim(), a.shortDescription ?? "");
  }
  for (const card of [...feed.spells, ...feed.relics, ...feed.equips]) file(rules, rules.cards, card.name.trim(), card.description ?? "");
  return rules;
};

await read
  .andThen((text) => Result.fromThrowable(() => JSON.parse(text) as unknown, () => "the rune feed is not JSON")().asyncAndThen((raw) => {
    const feed = Feed.safeParse(raw);
    return feed.success ? okAsync(feed.data) : errAsync(`the rune feed has an unexpected shape: ${feed.error.message}`);
  }))
  .map(build)
  .andThen((rules) => ResultAsync.fromPromise(writeFile(OUT, JSON.stringify(rules)), (e) => `cannot write the rules: ${e}`).map(() => rules))
  .match(
    (r) => console.log(`${Object.keys(r.abilities).length} abilities and ${Object.keys(r.cards).length} cards with nora effects; ${Object.keys(r.unread).length} not understood`),
    (e) => { console.error(e); process.exitCode = 1; },
  );
