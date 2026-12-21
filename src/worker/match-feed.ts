import { okAsync, type ResultAsync } from "neverthrow";
import type { MatchEvent, MatchPart } from "../match/events.ts";
import type { Reading } from "../wire/match-reader.ts";

type Held = { id: string; events: MatchEvent[]; over: boolean; have: number; told: boolean };
const PART_SIZE = 4000;

export function createMatchFeed(me: string, send: (part: MatchPart) => ResultAsync<number, string>) {
  let held: Held[] = [];
  const settled = (h: Held) => h.have >= h.events.length && h.told === h.over;

  const sendNext = (): ResultAsync<number, string> => {
    const h = held.find((x) => !settled(x));
    if (!h) return okAsync(0);
    const events = h.events.slice(h.have, h.have + PART_SIZE);
    const over = h.over && h.have + events.length === h.events.length;
    return send({ id: h.id, me, from: h.have, events, over }).andThen((have) => {
      const accepted = have === h.have + events.length;
      h.have = Math.min(have, h.events.length);
      h.told = accepted && over;
      held = held.filter((x) => !(x.over && settled(x)));
      return accepted ? sendNext().map((n) => n + events.length) : okAsync(events.length);
    });
  };

  return {
    add: ({ id, events, over }: Reading) => {
      const last = held.at(-1);
      const h = last?.id === id ? last : { id, events: [], over: false, have: 0, told: false };
      if (h !== last) held = [...held.filter((x) => x.over || !settled(x)), h];
      h.events.push(...events);
      h.over = over;
    },
    flush: sendNext,
  };
}
