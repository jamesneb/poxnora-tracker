import { readdir, readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { Result, ResultAsync } from "neverthrow";
import { analyze } from "../src/match/analyze.ts";
import { MatchFileSchema } from "../src/match/events.ts";
import { NORA_RULES } from "../src/match/nora-rules.ts";
import type { Action, Replay } from "../src/match/model.ts";

const OUT = new URL("../src/match/nora-learned.json", import.meta.url);
const dir = process.argv[2] ?? new URL("../data/players/matches", import.meta.url).pathname;
const MIN_HITS = 4;
const AGREEMENT = 0.9;

type Tally = { hits: number; paid: number; amounts: Set<number> };
const tallies = new Map<string, Tally>();

const explained = (a: Action) => a.pickups.length > 0 || a.fired.some((f) => NORA_RULES.abilities[f.name] || NORA_RULES.cards[f.name]);

function learnFrom(r: Replay) {
  const gear = new Map<number, string[]>();
  for (const a of r.actions) {
    if (a.kind === "equip" && a.actor !== null) gear.set(a.actor, [...(gear.get(a.actor) ?? []), a.name]);
    const landed = a.kind === "attack" && a.side === 0 && a.result !== "miss" && a.hits.some((h) => r.units.find((u) => u.id === h.to)?.side === 1);
    if (!landed || a.actor === null || explained(a)) continue;
    const actor = r.units.find((u) => u.id === a.actor);
    if (!actor) continue;
    for (const name of new Set([...(gear.get(actor.id) ?? []), ...actor.uses.map((x) => x.name), actor.name])) {
      const t = tallies.get(name) ?? { hits: 0, paid: 0, amounts: new Set<number>() };
      t.hits++;
      if (a.nora > 0) { t.paid++; t.amounts.add(a.nora); }
      tallies.set(name, t);
    }
  }
}

const parse = Result.fromThrowable((raw: Buffer) => MatchFileSchema.safeParse(JSON.parse(gunzipSync(raw).toString())), (e) => `${e}`);

await ResultAsync.fromPromise(readdir(dir), (e) => `cannot read ${dir}: ${e}`)
  .andThen((files) => ResultAsync.combine(files.filter((f) => f.endsWith(".json.gz")).map((f) => ResultAsync.fromPromise(readFile(`${dir}/${f}`), (e) => `${e}`))))
  .map((raws) => {
    for (const raw of raws) parse(raw).map((p) => { if (p.success) learnFrom(analyze(p.data)); });
    const sure = [...tallies].filter(([, t]) => t.hits >= MIN_HITS && t.paid / t.hits >= AGREEMENT && t.amounts.size === 1);
    const narrowest = sure.filter(([, t]) => !sure.some(([, o]) => o !== t && o.paid === t.paid && o.hits < t.hits));
    return Object.fromEntries(narrowest.map(([name, t]) => [name, { perHit: [...t.amounts][0], hits: t.hits }]));
  })
  .andThen((learned) => ResultAsync.fromPromise(writeFile(OUT, JSON.stringify(learned, null, 1)), (e) => `${e}`).map(() => learned))
  .match((l) => console.log("learned:", JSON.stringify(l)), (e) => { console.error(e); process.exitCode = 1; });
