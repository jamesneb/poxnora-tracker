import type { EventOf } from "../match/events.ts";
import type { GameText } from "./game-text.ts";
import { nested } from "./match-cards.ts";
import { all, text, type Fields } from "./protobuf.ts";

type Line = Omit<EventOf<"log">, "at" | "g">;
type Costs = { runes: Map<number, number>; equips: { unit: number; name: string; owner: string; cost: number }[]; deployed: Set<number> };

const UNIT = /<info type="idol" id="(-?\d+)"/;
const COST = /cost="(\d+)"/;
const CAST = /^spell\..+\.deploy$/;
const MAX_ARGS = 12;

export const linesIn = (f: Fields, words: GameText): Line[] =>
  nested(f, 1).map((m) => {
    const raw = all(m, 2).slice(0, MAX_ARGS).map((b) => b.toString("utf8"));
    const args = raw.map((a) => ({ t: words.sentence("", [a]).slice(2, 402), unit: a.match(UNIT)?.[1] }));
    const key = text(m, 1).slice(0, 400);
    return { k: "log", key, text: words.sentence(key, raw).slice(0, 1000), args: args.map(({ t, unit }) => (unit === undefined ? { t } : { t, unit: Number(unit) })) };
  });

export function costsIn(logs: Fields[], words: GameText): Costs {
  const costs: Costs = { runes: new Map(), equips: [], deployed: new Set() };
  for (const m of logs.flatMap((f) => nested(f, 1))) {
    const key = text(m, 1);
    const args = all(m, 2).map((b) => b.toString("utf8"));
    const unit = Number(args[1]?.match(UNIT)?.[1] ?? -1);
    if (key === "spawn.deploy") costs.deployed.add(unit);
    if (key === "equipment.equip") costs.equips.push({ owner: args[0] ?? "", unit, name: words.sentence("", [args[2] ?? ""]).slice(2), cost: Number(args[2]?.match(COST)?.[1] ?? 0) });
    if (CAST.test(key)) costs.runes.set(Number(args[2]), Number(args[3]) || 0);
  }
  return costs;
}
