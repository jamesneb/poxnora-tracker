import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { MatchFileSchema, type MatchFile } from "../src/match/events.ts";
import { gameText } from "../src/wire/game-text.ts";
import type { Frame } from "../src/wire/frames.ts";
import { createMatchReader } from "../src/wire/match-reader.ts";

const open = (name: string) => gunzipSync(readFileSync(new URL(`fixtures/${name}`, import.meta.url))).toString("utf8");
export const words = gameText(open("match-words.txt.gz"));
export const frames: Frame[] = open("match-bot.jsonl.gz").split("\n").map((l) => JSON.parse(l) as { at: number; body: string }).map(({ at, body }) => ({ at, type: 0x40000, body: Buffer.from(body, "base64") }));

export function recorded(list: Frame[] = frames): MatchFile {
  const read = createMatchReader(() => words);
  const parts = list.flatMap((f) => read(f) ?? []);
  return MatchFileSchema.parse({ id: parts[0].id, me: "ImbaGosu", over: parts.at(-1)?.over, events: parts.flatMap((p) => p.events) });
}
