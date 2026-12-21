import { readFileSync } from "node:fs";
import { Result } from "neverthrow";

export type Party = "self" | "enemy" | "owner" | "both";
export type Test = {
  side?: "friendly" | "enemy"; kind?: "champion" | "relic"; real?: boolean; summoned?: boolean;
  traits?: string[]; kin?: boolean; ability?: string; effect?: string; named?: string; minCost?: number; within?: number; equipped?: boolean;
};
export type Fact = "charges" | "ap" | "hits" | "fonts" | "globes" | "terrain" | "attacks" | "lifeLost";
export type Count = { test: Test } | { fact: Fact };
export type Basis = "cost" | "damage" | "spellCost" | "gear";
export type Term = {
  to: Party; n?: number; share?: number; of?: Basis; base?: number; take?: boolean; all?: boolean;
  per?: Count; max?: number; maxShare?: number; perMax?: number; subject: "target" | "victim" | "self";
  if?: Test; unless?: Test; outnumbered?: boolean;
  when: "now" | "ends" | "dies" | "later" | "during" | "gone" | "attacks" | "turns" | "hit"; turns?: number;
};
export type SpendKind = "champion" | "relic" | "spell" | "equipment";
export type Price = { payer: Party; kinds: SpendKind[]; test?: Test; n?: number; share?: number; span: "aura" | "next" | number };
export type Flow = { kind: "split"; keep: number; pass: number } | { kind: "mirror" } | { kind: "tithe"; share: number };
export type Rule = { terms: Term[]; prices: Price[]; flows: Flow[]; transform?: true };
export type NoraRules = { abilities: Record<string, Rule>; cards: Record<string, Rule>; champions: Record<string, { t: string[]; c: number }>; unread: Record<string, string> };

const EMPTY: NoraRules = { abilities: {}, cards: {}, champions: {}, unread: {} };
const read = <T>(name: string) => Result.fromThrowable(() => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8")) as T, (e) => `${e}`)();

function withLearned(rules: NoraRules, learned: Record<string, { perHit: number }>): NoraRules {
  for (const [name, { perHit }] of Object.entries(learned)) {
    const into = rules.abilities[name] ? rules.abilities : rules.cards;
    into[name] = { ...(into[name] ?? { terms: [], prices: [], flows: [] }) };
    into[name].terms = [...into[name].terms, { to: "self", n: perHit, subject: "self", when: "hit" }];
  }
  return rules;
}

export const NORA_RULES: NoraRules = withLearned(read<NoraRules>("nora-rules.json").unwrapOr(EMPTY), read<Record<string, { perHit: number }>>("nora-learned.json").unwrapOr({}));
