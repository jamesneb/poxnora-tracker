import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { errAsync, okAsync, ResultAsync } from "neverthrow";

const GAME = "Pox Nora";
const DATA_FILE = "sharedassets0.assets";
const WINDOWS = process.platform === "win32";

const STEAM_HOMES = WINDOWS
  ? [join(process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)", "Steam"), join(process.env.ProgramFiles ?? "C:\\Program Files", "Steam")]
  : [join(homedir(), "Library/Application Support/Steam")];

/** Where Unity keeps the game's own log, Player.log, on each system. */
export const GAME_LOG_DIR = WINDOWS
  ? join(process.env.USERPROFILE ?? homedir(), "AppData", "LocalLow", "Desert Owl Games", "PoxNora")
  : join(homedir(), "Library/Logs/Desert Owl Games/PoxNora");

const exists = (path: string) => ResultAsync.fromPromise(stat(path), () => null).map(() => true).orElse(() => okAsync(false));

/** Steam lists every folder it installs games into, on any drive, in libraryfolders.vdf. */
const libraries = (): ResultAsync<string[], never> =>
  ResultAsync.combine(STEAM_HOMES.map((home) =>
    ResultAsync.fromPromise(readFile(join(home, "steamapps", "libraryfolders.vdf"), "utf8"), () => null)
      .map((vdf) => [home, ...[...vdf.matchAll(/"path"\s+"([^"]+)"/g)].map(([, p]) => p.replace(/\\\\/g, "\\"))])
      .orElse(() => okAsync([home])))).map((all) => [...new Set(all.flat())]);

/** The Mac game is PoxNora.app; on Windows Unity puts its data beside the program, in a folder ending "_Data". */
function dataIn(game: string): ResultAsync<string | null, never> {
  const mac = join(game, "PoxNora.app", "Contents", "Resources", "Data", DATA_FILE);
  return exists(mac).andThen((found) => found ? okAsync<string | null, never>(mac) :
    ResultAsync.fromPromise(readdir(game), () => null)
      .map((names) => names.filter((n) => n.endsWith("_Data")).map((n) => join(game, n, DATA_FILE)))
      .orElse(() => okAsync<string[], never>([]))
      .andThen((candidates) => ResultAsync.combine(candidates.map((c) => exists(c).map((ok) => (ok ? c : null)))))
      .map((found) => found.find((c) => c !== null) ?? null));
}

/** The game data file that holds its English text, wherever Steam installed the game. */
export const gameDataFile = (): ResultAsync<string, string> =>
  libraries()
    .andThen((dirs) => ResultAsync.combine(dirs.map((d) => dataIn(join(d, "steamapps", "common", GAME)))))
    .andThen((found) => {
      const file = found.find((f) => f !== null);
      return file ? okAsync(file) : errAsync(`${GAME} was not found in any Steam library`);
    });
