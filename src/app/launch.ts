import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { errAsync, okAsync, Result, ResultAsync } from "neverthrow";
import { z } from "zod";
import { allowCapture, ask, HOME, NAME, openPage, tell } from "./desktop.ts";

const SETTINGS = join(HOME, "settings.json");
const PID = join(HOME, "tracker.pid");
const PORT = 3000;
const SITE = `http://localhost:${PORT}`;
const PAGE = `${SITE}/m/live`;
const READY_TRIES = 40;
const READY_WAIT_MS = 500;
const Settings = z.object({ player: z.string().min(1).max(100), token: z.string().min(24) });
type Settings = z.infer<typeof Settings>;

const say = (line: string) => console.log(`[tracker] ${new Date().toLocaleString()} ${line}`);
const saved = (what: string) => (e: unknown) => `cannot save ${what} in ${HOME}: ${e instanceof Error ? e.message : String(e)}`;

function settings(): ResultAsync<Settings, string> {
  const parse = Result.fromThrowable((text: string) => Settings.parse(JSON.parse(text)), () => "unreadable");
  return ResultAsync.fromPromise(readFile(SETTINGS, "utf8"), () => "none")
    .andThen((text) => parse(text))
    .orElse(() =>
      ask("What is your Pox Nora player name? It is the name other players see in a match.")
        .mapErr(() => "No player name was given, so the tracker cannot tell your side from your opponent's. Start it again and type your player name.")
        .map((player) => ({ player, token: randomBytes(24).toString("hex") }))
        .andThen((s) => ResultAsync.fromPromise(writeFile(SETTINGS, JSON.stringify(s)), saved("settings")).map(() => s)));
}

const running = () => ResultAsync.fromPromise(fetch(`${SITE}/api/matches`), () => "down").map((r) => r.ok).orElse(() => okAsync(false));

function ready(tries = READY_TRIES): ResultAsync<void, string> {
  return running().andThen((up) =>
    up ? okAsync(undefined)
      : tries <= 0 ? errAsync(`The tracker's page did not start. Something else on this computer may be using port ${PORT}.`)
        : ResultAsync.fromSafePromise(new Promise((r) => setTimeout(r, READY_WAIT_MS))).andThen(() => ready(tries - 1)));
}

/** The website and the recorder run side by side; when either stops, both stop, so nothing keeps running half-way. */
function startParts(s: Settings): ChildProcess[] {
  const env = { ...process.env, PORT: String(PORT), SERVER_URL: SITE, WORKER_TOKEN: s.token, POX_PLAYER: s.player, DATA_DIR: join(HOME, "data") };
  const children = ["server", "recorder"].map((part) =>
    spawn(process.execPath, ["--disable-warning=ExperimentalWarning", fileURLToPath(new URL(`../${part}/main.ts`, import.meta.url))], { env, stdio: "inherit", windowsHide: true }));
  const stop = () => children.forEach((c) => c.kill());
  children.forEach((c) => c.once("exit", () => {
    stop();
    void rm(PID, { force: true });
    say(`${NAME} has stopped.`);
  }));
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, stop);
  return children;
}

await ResultAsync.fromPromise(mkdir(join(HOME, "data"), { recursive: true }), saved("data"))
  .andThen(running)
  .andThen((up) => {
    if (up) return openPage(PAGE).map(() => say(`${NAME} is already running; its page is open in the browser.`));
    return settings()
      .andThen((s) => allowCapture().map(() => s))
      .andThen((s) => ResultAsync.fromPromise(writeFile(PID, String(process.pid)), saved("its process number")).map(() => startParts(s)))
      .andThen((children) => ready().mapErr((problem) => { children.forEach((c) => c.kill()); return problem; }))
      .andThen(() => openPage(PAGE))
      .map(() => say(`${NAME} is running. Its page is ${PAGE}`));
  })
  .match(() => undefined, (problem) => {
    say(problem);
    process.exitCode = 1;
    return tell(problem).match(() => undefined, () => undefined);
  });
