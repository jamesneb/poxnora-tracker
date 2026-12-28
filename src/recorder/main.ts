import type { SeenMatch } from "../domain.ts";
import { createMapNoter } from "../wire/game-map.ts";
import { gameText, readGameText } from "../wire/game-text.ts";
import { listenForMatches } from "../wire/listener.ts";
import { createMatchReader } from "../wire/match-reader.ts";
import { readRuneNames, withRuneNames } from "../wire/rune-names.ts";
import { createMatchFeed } from "../worker/match-feed.ts";
import { createOutbox } from "../worker/outbox.ts";
import { createServerApi } from "../worker/server-api.ts";
import { createRecorderStatus } from "./status.ts";

const MATCH_MS = 1000;
const STATUS_MS = 5000;
const SEEN_MS = 15_000;

const log = (line: string) => console.log(`[recorder] ${new Date().toLocaleTimeString()} ${line}`);
const need = (key: string) => {
  const value = process.env[key];
  if (value) return value;
  console.error(`[recorder] ${key} is not set; copy .env.example to .env and fill it in`);
  process.exit(1);
};

const server = createServerApi(need("SERVER_URL"), need("WORKER_TOKEN"));
const feed = createMatchFeed(process.env.POX_PLAYER || need("POX_USERNAME"), server.match);
const seen = createOutbox(server.seen);
const status = createRecorderStatus();

let words = gameText("");
const refreshWords = () => readGameText().match((w) => { words = w; }, log);
const readMatch = createMatchReader(() => words);
const withMap = createMapNoter();

let trouble = "";
const complain = (e: string) => { if (e !== trouble) log(e); trouble = e; };
const repeat = (send: () => PromiseLike<unknown>, ms: number): void => void send().then(() => setTimeout(() => repeat(send, ms), ms));
const sideText = (side: SeenMatch["winners"]) => side.map((p) => `${p.name} (${p.factions.join(" + ") || "unknown"}, ${p.runes.length} runes seen)`).join(" and ");

await refreshWords();
repeat(() => feed.flush().match(() => { trouble = ""; }, complain), MATCH_MS);
repeat(() => server.recorder(status.now()).match(() => undefined, complain), STATUS_MS);
repeat(() => seen.flush().match(() => undefined, complain), SEEN_MS);

listenForMatches((m) => {
  void refreshWords();
  log(`match over: ${sideText(m.winners)} beat ${sideText(m.losers)}`);
  readRuneNames().match((names) => seen.add(withRuneNames(m, names)), (e) => { log(e); seen.add(m); });
}, (frame) => {
  const reading = readMatch(frame);
  if (reading) feed.add(withMap(reading));
  status.saw(frame, reading !== null);
}, (line, hearing) => {
  status.heard(line, hearing);
  log(line);
});
