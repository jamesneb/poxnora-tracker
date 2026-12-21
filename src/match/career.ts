import type { Digest } from "./analyze.ts";
import { METRICS, type Metrics } from "./metrics.ts";
import { sum } from "./model.ts";

export type Champion = {
  name: string; matches: number; wins: number; decided: number; deploys: number; turn: number; dealt: number; perNora: number; perAp: number | null;
  kills: number; deaths: number; killValue: number; lostValue: number; moving: number; healing: number; capped: number;
};

const RECENT = 20;
const ENOUGH = 3;
const counted = (d: Digest) => !d.partial && d.over;

export function usualMetrics(digests: Digest[], before: number): { matches: number; metrics: Metrics | null } {
  const past = digests.filter((d) => counted(d) && d.startedAt < before).slice(0, RECENT);
  if (past.length < ENOUGH) return { matches: past.length, metrics: null };
  const average = (id: keyof Metrics) => {
    const known = past.flatMap((d) => d.metrics[id] ?? []);
    return known.length ? sum(known, (n) => n) / known.length : null;
  };
  return { matches: past.length, metrics: Object.fromEntries(METRICS.map(({ id }) => [id, average(id)])) as Metrics };
}

export function championTable(digests: Digest[]): Champion[] {
  const played = digests.filter(counted).flatMap((d) => d.champions.map((c) => ({ ...c, match: d.id, won: d.won })));
  return [...new Set(played.map((c) => c.name))].map((name) => {
    const list = played.filter((c) => c.name === name);
    const matches = new Map(list.map((c) => [c.match, c.won]));
    const spent = sum(list, (c) => c.spent);
    return {
      name, matches: matches.size, wins: [...matches.values()].filter((w) => w === true).length, decided: [...matches.values()].filter((w) => w !== null).length,
      deploys: list.length, turn: sum(list, (c) => c.turn) / list.length, dealt: sum(list, (c) => c.dealt) / list.length,
      perNora: sum(list, (c) => c.dealt) / Math.max(1, sum(list, (c) => c.cost)), perAp: spent ? sum(list, (c) => c.dealt) / spent : null,
      kills: sum(list, (c) => c.kills), deaths: list.filter((c) => c.died).length, killValue: sum(list, (c) => c.killValue), lostValue: sum(list.filter((c) => c.died), (c) => c.cost),
      moving: spent ? sum(list, (c) => c.moved) / spent : 0, healing: sum(list, (c) => c.healing) / list.length, capped: sum(list, (c) => c.capped),
    };
  }).sort((a, b) => b.deploys - a.deploys || b.dealt - a.dealt);
}
