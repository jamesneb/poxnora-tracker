import type { Flow, Price, Rule, SpendKind, Term } from "./nora-rules.ts";
import { countOf, num, partyBefore, singular, testOf } from "./nora-phrase.ts";

const MENTIONS = /\bnora\b/;
const INNER = /\(([^()]*)\)/g;

export const plain = (text: string) =>
  text.replace(/<[^>]+>/g, "").replace(/\(up to (\d+)\)/gi, "up to $1").replace(/\(to (?:a )?maximum of (\d+)\)/gi, "to at most $1").replace(/\s+/g, " ").trim();

export function grantedIn(text: string): [string, string][] {
  const found: [string, string][] = [];
  let rest = plain(text);
  while (INNER.test(rest)) {
    for (const m of rest.matchAll(/([A-Z][\w']*(?:[ :-]+[A-Z][\w']*)*) \(([^()]+)\)/g)) found.push([m[1].trim(), m[2]]);
    rest = rest.replace(INNER, "");
  }
  return found;
}

const bare = (text: string) => { let t = plain(text); while (INNER.test(t)) t = t.replace(INNER, ""); return t.toLowerCase(); };

function priceOf(s: string): Price | null {
  const m = s.match(/(.*?)(?:costs? (\d+)(%)? (less|more|additional) nora|has its nora cost reduced by (\d+)|receive a (\d+)% nora refund|you are refunded (\d+)% of the nora cost)/);
  if (!m || /when this champion comes into play/.test(s)) return null;
  const subject = m[1];
  const up = m[4] === "more" || m[4] === "additional";
  const value = Number(m[2] ?? m[5] ?? m[6] ?? m[7]);
  const share = m[3] !== undefined || m[6] !== undefined || m[7] !== undefined;
  const kinds = new Set<SpendKind>();
  if (/non-champion/.test(subject)) ["spell", "relic", "equipment"].forEach((k) => kinds.add(k as SpendKind));
  if (/spell/.test(subject)) kinds.add("spell");
  if (/relic/.test(subject)) kinds.add("relic");
  if (/equipment/.test(subject)) kinds.add("equipment");
  const next = subject.match(/next ([a-z']+(?: [a-z']+)?)(?: that| with|,| deployed)/);
  if (!kinds.size || (next && !/spell|relic|equipment|non-champion/.test(next[1]))) kinds.add("champion");
  const price: Price = { payer: /\ball spells\b/.test(subject) ? "both" : /opposing|opponent/.test(subject) ? "enemy" : "self", kinds: [...kinds], span: /\bnext\b/.test(subject) ? "next" : num(s.match(/for (\d+) turns/)) ?? "aura" };
  price[share ? "share" : "n"] = up ? value : -value;
  if (kinds.has("champion")) {
    const named = subject.replace(/^.*?(while this champion is in play, |, )/, "").replace(/^the /, "").replace(/ (that you deploy|from the runedock)/g, "").trim();
    price.test = /share a race or class/.test(subject) ? { kin: true } : next ? { traits: [singular(next[1])], minCost: num(subject.match(/(\d+) or more/)) } : { named: singular(named) };
  }
  return price;
}

function flowOf(s: string): Flow | null {
  const split = s.match(/gain (\d+)% of that amount, and you gain (\d+)%/);
  if (split) return { kind: "split", keep: Number(split[1]), pass: Number(split[2]) };
  if (/the other player gains an equal amount/.test(s)) return { kind: "mirror" };
  const tithe = s.match(/casts a spell, the enemy gains nora equal to (\d+)% of that spell/);
  return tithe ? { kind: "tithe", share: Number(tithe[1]) } : null;
}

const SHARE = [
  /nora equal to (\d+)% of (the actual damage|the damage|[^.,]*?cost)/, /(\d+)% of (?:its|the [a-z' ]+?|that [a-z' ]+?) nora cost (?:is )?refunded/,
  /has (\d+)% of its (nora cost) refunded/, /gain (?:up to )?(\d+)% of (its nora cost)/, /receive a (\d+)% (nora refund) when this champion comes into play/,
  /refunded (\d+)% of the [a-z' ]+? (nora cost)/, /recover nora equal to (\d+)% of the [a-z' ]+? (cost)/, /gain (\d+)% of the (damage) taken in nora/,
];
const WHOLE = /nora equal to half (?:of )?(?:its|the [a-z' ]+?)(?: nora)? cost|nora equal to that unit'?s nora cost|its nora cost is refunded|(the nora cost of the equipment) is refunded/;

function amountOf(c: string): Partial<Term> | null {
  if (/loses? all (?:remaining )?nora/.test(c)) return { all: true, to: /each player/.test(c) ? "both" : "self" };
  const steal = num(c.match(/loses up to (\d+) nora and you gain/));
  if (steal !== undefined) return { n: steal, take: true, to: "self" };
  const plus = c.match(/nora equal to (\d+) plus the ap lost/);
  if (plus) return { base: Number(plus[1]), n: 1, per: { fact: "ap" }, to: "self" };
  for (const p of SHARE) {
    const m = c.match(p);
    if (m) return { share: Number(m[1]), of: /damage/.test(m[2] ?? "") ? "damage" : /spell/.test(m[2] ?? "") ? "spellCost" : "cost", to: partyBefore(c.slice(0, m.index)) };
  }
  const whole = c.match(WHOLE);
  if (whole) return { share: /half/.test(whole[0]) ? 50 : 100, of: whole[1] ? "gear" : "cost", to: partyBefore(c.slice(0, whole.index)) };
  const gain = c.match(/(?:gains?|receive|recover|regain|are refunded|is refunded|refunded|^) ?(?:up to )?(\d+) (?:additional )?nora/);
  if (gain && Number(gain[1]) > 0) return { n: Number(gain[1]), to: gain.index === 0 && !/gain|receive|recover|refund/.test(gain[0]) ? "self" : partyBefore(c.slice(0, gain.index)) };
  const lose = c.match(/loses? (\d+) nora/);
  if (lose) return { n: -Number(lose[1]), to: partyBefore(c.slice(0, lose.index)) === "self" ? "self" : "enemy" };
  const fee = num(c.match(/(?:this ability|it|ability) costs (\d+) +nora/));
  return fee ? { n: -fee, to: "self" } : null;
}

function timing(s: string): Partial<Term> {
  if (/if (?:this|the) effect (?:leaves play|ends|ends or is removed|is removed)[^,]*before/.test(s)) return { when: "ends" };
  if (/(?:is destroyed|dies) while this effect is active/.test(s)) return { when: "dies" };
  if (/at the beginning of its owner'?s next turn|at the end of the turn/.test(s)) return { when: "later", turns: 1 };
  if (/after (\d+) turns/.test(s)) return { when: "later", turns: num(s.match(/after (\d+) turns/)) };
  if (/after this champion has made (\d+)/.test(s)) return { when: "attacks", turns: num(s.match(/has made (\d+)/)) };
  if (/^for (\d+) (?:rounds|turns),.*at the (?:end|beginning|start) of your turns/.test(s)) return { when: "turns", turns: num(s.match(/for (\d+)/)) };
  if (/^for (\d+) turns, you gain/.test(s)) return { when: "during", turns: num(s.match(/for (\d+) turns/)) };
  if (/when (?:this equipment or )?equipped champion is destroyed/.test(s)) return { when: "gone" };
  return { when: "now" };
}

const PER = /for (?:each|every) ([^,]+?)(?:,|$| to a maximum| up to| to at most)/;
const OTHER = /(?:champion|relic|construct|unit|treefolk)s?[a-z' ]{0,20}? (?:is|are) (?:destroyed|returned)|\bdestroys\b|sacrific|respawn/;

function termOf(body: string, s: string, c: string): Term | null {
  const amount = amountOf(c);
  if (!amount) return null;
  const subject = /when this (?:unit|champion) is destroyed/.test(s) ? "self" : /\btarget\b/.test(body) ? "target" : OTHER.test(s) ? "victim" : "self";
  const term: Term = { to: "self", subject, when: "now", ...timing(s), ...amount };
  const per = c.match(PER) ?? (/ as well as /.test(s) ? null : s.match(PER));
  if (per && !term.per && (c !== s || !/ as well as /.test(s))) term.per = countOf(per[1]);
  if (/occupying (?:snow|ice|water|lava|vegetation)/.test(s)) term.per = { fact: "terrain" };
  const max = s.match(/to a maximum of (\d+)(%)?/) ?? (term.per ? s.match(/up to (\d+)/) : null);
  if (max) term[max[2] ? "maxShare" : "max"] = Number(max[1]);
  const most = num(s.match(/to at most (\d+)/));
  if (most !== undefined) term.perMax = most;
  const cond = s.match(/\bif (?:the |this |target |equipped )*(?:target|it|champion|unit|relic|target champion)[^,]*? (?:is a |is an |is |has |was )(.+?)(?:,|$)/);
  if (cond && !/while this effect|leaves play|ends or/.test(cond[0])) term.if = testOf(cond[1]);
  if (/if your enemy controls more champions than you/.test(s)) term.outnumbered = true;
  return term;
}

export function readRule(text: string): Rule | null {
  const body = bare(text);
  if (!MENTIONS.test(body)) return null;
  const rule: Rule = { terms: [], prices: [], flows: [] };
  if (/rune played fails|attempts to deploy a champion/.test(body)) rule.terms.push({ to: "enemy", share: -100, of: "cost", subject: "victim", when: "now" });
  for (const s of body.split(/(?<=[.!])\s+/).map((x) => x.replace(/[.!]$/, "").trim())) {
    if (!MENTIONS.test(s)) continue;
    const flow = flowOf(s);
    if (flow) { rule.flows.push(flow); continue; }
    const price = priceOf(s);
    if (price) { rule.prices.push(price); continue; }
    for (const c of s.split(/,? as well as /)) {
      const term = termOf(body, s, c);
      if (!term || (term.n === 0 && !term.base)) continue;
      if (/\binstead\b/.test(s) && term.if && rule.terms.length) Object.assign(term, { subject: rule.terms[rule.terms.length - 1].subject }, { unless: undefined }) && (rule.terms[rule.terms.length - 1].unless = term.if);
      rule.terms.push(term);
    }
  }
  return rule;
}
