import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { MatchEvent } from "../match/events.ts";
import { GAME_LOG_DIR } from "./game-files.ts";
import type { Reading } from "./match-reader.ts";

const MAP = /^Loading map (\S+)\s*$/;
const SCENE = /^Loading Scene /;
const LOOK_MS = 1000;

/** The map of the game on screen: the last one the client loaded since it last changed scene, or null before it has. */
export function mapInLog(text: string): string | null {
  let map: string | null = null;
  for (const line of text.split(/\r?\n/)) {
    if (SCENE.test(line)) map = null;
    map = line.match(MAP)?.[1] ?? map;
  }
  return map;
}

const readLog = (): string => {
  try {
    return readFileSync(join(GAME_LOG_DIR, "Player.log"), "utf8");
  } catch {
    return "";
  }
};

/** Puts a map event before the events of each match once the game's own log names its map, looking at most once a second. */
export function createMapNoter(read: () => string = readLog) {
  const named = new Set<string>();
  let lookedAt = -Infinity;
  return (r: Reading): Reading => {
    if (named.has(r.id) || !r.events.length || r.events[0].at - lookedAt < LOOK_MS) return r;
    lookedAt = r.events[0].at;
    const map = mapInLog(read());
    if (!map) return r;
    named.add(r.id);
    const { at, g } = r.events[0];
    return { ...r, events: [{ k: "map", at, g, name: map } as MatchEvent, ...r.events] };
  };
}
