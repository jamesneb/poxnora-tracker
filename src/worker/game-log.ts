import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { ResultAsync, okAsync, errAsync } from "neverthrow";
import type { LoggedGame, LoggedGames } from "../domain.ts";
import { GAME_LOG_DIR } from "../wire/game-files.ts";

const DECK = /^Entering Quickmatch with deck: (.+)$/;
const SCENE = /^Loading Scene (Game|Lobby):\S* started @ (\d+(?:\.\d+)?)/;

export type GameLog = { text: string; launchedAt: number; closedAt: number | null };

/**
 * Reads the decks played out of a Pox Nora log.
 *
 * Its lines carry no clock time, but scene changes give the seconds since launch, and the file is created at launch.
 * The game renames the file on the next launch, which keeps its creation time, so a game gets the same times whichever
 * name it is read under. `closedAt` is null while the log may still grow; a game cut short by quitting ends there.
 */
export function parseGameLog({ text, launchedAt, closedAt }: GameLog): LoggedGame[] {
  const at = (seconds: number) => Math.round(launchedAt / 1000 + seconds) * 1000;
  const games: LoggedGame[] = [];
  let deck: string | null = null;
  let playing: { deck: string; start: number } | null = null;
  const finish = (end: number) => {
    if (playing) games.push({ deck: playing.deck, startedAt: new Date(playing.start).toISOString(), endedAt: new Date(end).toISOString() });
    playing = null;
  };
  for (const line of text.split(/\r?\n/)) {
    deck = line.match(DECK)?.[1].trim().slice(0, 100) || deck;
    const scene = line.match(SCENE);
    if (!scene) continue;
    const now = at(Number(scene[2]));
    finish(now);
    if (scene[1] === "Game" && deck) [playing, deck] = [{ deck, start: now }, null];
  }
  if (closedAt !== null) finish(closedAt);
  return games;
}

const missing = (e: unknown) => e instanceof Error && "code" in e && e.code === "ENOENT";

/** No log means the game has not run on this computer, which is no error. */
const readLog = (name: string, open: boolean): ResultAsync<LoggedGame[], string> => {
  const file = join(GAME_LOG_DIR, name);
  return ResultAsync.fromPromise(Promise.all([readFile(file, "utf8"), stat(file)]), (e) => e)
    .map(([text, s]) => parseGameLog({ text, launchedAt: s.birthtimeMs, closedAt: open ? null : s.mtimeMs }))
    .orElse((e) => (missing(e) ? okAsync<LoggedGame[], string>([]) : errAsync(String(e))));
};

export const readGameLogs = (): ResultAsync<LoggedGame[], string> =>
  ResultAsync.combine([readLog("Player-prev.log", false), readLog("Player.log", true)]).map((both) => both.flat());

/** Sends the games whenever they differ from the last ones the server accepted. Answers how many it sent, 0 for none. */
export function createGameWatcher(player: string, read: () => ResultAsync<LoggedGame[], string>, send: (g: LoggedGames) => ResultAsync<void, string>) {
  let accepted = "[]";
  return (): ResultAsync<number, string> =>
    read().andThen((games) => {
      const now = JSON.stringify(games);
      if (now === accepted) return okAsync(0);
      return send({ player, games }).map(() => ((accepted = now), games.length));
    });
}
