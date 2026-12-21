import { okAsync } from "neverthrow";
import type { WorkerHealth } from "../domain.ts";
import { chrome, createClearanceReader } from "./chrome.ts";
import { cycle, nextDelay, OK } from "./cycle.ts";
import { createGameWatcher, readGameLogs } from "./game-log.ts";
import { createPoxClient } from "./pox-client.ts";
import { createServerApi } from "./server-api.ts";

const need = (key: string) => {
  const v = process.env[key];
  if (!v) {
    console.error(`[worker] ${key} is not set; copy .env.example to .env and fill it in`);
    process.exit(1);
  }
  return v;
};

const log = (line: string) => console.log(`[worker] ${new Date().toLocaleTimeString()} ${line}`);
const pollMs = Number(process.env.POLL_SECONDS ?? 15) * 1000;
const server = createServerApi(need("SERVER_URL"), need("WORKER_TOKEN"));

/** The Keychain window waits as long as nobody answers it, so the page is told why nothing is arriving. */
const secret = () =>
  server.health({ state: "needs-keychain", detail: "waiting for an answer" })
    .orElse(() => okAsync(undefined))
    .andThen(chrome.secret)
    .andThen((key) => server.health(OK).orElse(() => okAsync(undefined)).map(() => key));
const clearance = createClearanceReader({ ...chrome, secret });
const pox = createPoxClient({ username: need("POX_USERNAME"), password: need("POX_PASSWORD"), clearance });

async function loop(lastMs: number): Promise<void> {
  const health: WorkerHealth = await cycle(pox, server, log)
    .andThen((h) => server.health(h).map(() => h))
    .match((h) => h, (e) => (log(e), OK));
  const delay = nextDelay(health, lastMs, pollMs);
  setTimeout(() => loop(delay), delay);
}

/** Apart from the main loop, because that one stands still while the Keychain window is open. */
const games = createGameWatcher(process.env.POX_PLAYER || need("POX_USERNAME"), readGameLogs, server.games);
const watchGames = (): Promise<void> =>
  games().match((sent) => { if (sent) log(`game log: ${sent} games with a deck`); }, (e) => log(`game log: ${e}`))
    .then(() => void setTimeout(watchGames, pollMs));

log(`polling every ${pollMs / 1000}s; macOS will ask once for access to Chrome's cookie key`);
loop(pollMs);
watchGames();
