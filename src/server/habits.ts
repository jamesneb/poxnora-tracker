import { slug, type Match } from "../domain.ts";
import { opponentsOf, tallyIn, won, type Tally } from "./tally.ts";

const MINUTE = 60_000;
/** Starting the next game within this long of the last one ending counts as the same sitting. */
const SAME_SITTING_MS = 30 * MINUTE;
const CLOSE_RATING = 100;

const LENGTHS = [[2, "Under 2 min"], [10, "2–9 min"], [20, "10–19 min"], [30, "20–29 min"], [45, "30–44 min"], [Infinity, "45 min or more"]] as const;
const MOMENTUM = ["After a win", "After a loss", "First of a sitting"] as const;
const STRENGTH = [`${CLOSE_RATING}+ above`, `Within ${CLOSE_RATING}`, `${CLOSE_RATING}+ below`] as const;

type Row = { label: string } & Tally;
type Streak = { won: boolean; length: number };
export type Habits = {
  momentum: Row[]; lengths: Row[]; years: Row[]; strength: Row[];
  streaks: { win: number; loss: number; current: Streak | null };
};

const endOf = (m: Match) => Date.parse(`${m.playedAt}Z`);
const lengthOf = (m: Match) => LENGTHS.find(([under]) => m.durationMinutes !== null && m.durationMinutes < under)?.[1] ?? null;

/** How each match followed on from the one before it. The site's time for a match is when it ended. */
function momentumOf(oldestFirst: Match[], name: string) {
  return new Map(oldestFirst.map((m, i) => {
    const before = oldestFirst[i - 1];
    const pause = before ? endOf(m) - (m.durationMinutes ?? 0) * MINUTE - endOf(before) : Infinity;
    return [m.key, pause > SAME_SITTING_MS ? MOMENTUM[2] : MOMENTUM[won(before, name) ? 0 : 1]] as const;
  }));
}

function streaks(oldestFirst: Match[], name: string): Habits["streaks"] {
  const best = { win: 0, loss: 0 };
  let current = null as Streak | null;
  for (const m of oldestFirst) {
    const w = won(m, name);
    current = { won: w, length: current?.won === w ? current.length + 1 : 1 };
    const side = w ? "win" : "loss";
    best[side] = Math.max(best[side], current.length);
  }
  return { ...best, current };
}

/** `all` is the whole history, newest first; `from` limits what is counted, not what a match is compared with. */
export function habits(all: Match[], name: string, from: string | null, ratings: Map<string, number>): Habits {
  const matches = from === null ? all : all.filter((m) => m.playedAt >= from);
  const oldestFirst = matches.toReversed();
  const momentum = momentumOf(all.toReversed(), name);
  const mine = ratings.get(slug(name));
  const strengthOf = (m: Match) => {
    const [only, ...others] = opponentsOf(m, name);
    const theirs = only && !others.length ? ratings.get(slug(only)) : undefined;
    if (mine === undefined || theirs === undefined) return null;
    return STRENGTH[theirs - mine >= CLOSE_RATING ? 0 : mine - theirs >= CLOSE_RATING ? 2 : 1];
  };
  const yearOf = (m: Match) => m.playedAt.slice(0, 4);
  return {
    momentum: tallyIn(MOMENTUM, matches, name, (m) => momentum.get(m.key) ?? null),
    lengths: tallyIn(LENGTHS.map(([, label]) => label), matches, name, lengthOf),
    years: tallyIn([...new Set(matches.map(yearOf))], matches, name, yearOf),
    strength: tallyIn(STRENGTH, matches, name, strengthOf),
    streaks: streaks(oldestFirst, name),
  };
}
