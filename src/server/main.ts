import { fileURLToPath } from "node:url";
import { createApp } from "./app.ts";

const MIN_TOKEN = 24;
const root = fileURLToPath(new URL("../..", import.meta.url));
const token = process.env.WORKER_TOKEN ?? "";
const port = Number(process.env.PORT ?? 3000);
const dataDir = process.env.DATA_DIR ?? `${root}data/players`;

if (token.length < MIN_TOKEN) {
  console.error(`WORKER_TOKEN must be set to a random string of at least ${MIN_TOKEN} characters`);
  process.exit(1);
}

createApp({ dataDir, publicDir: `${root}public`, token }).match(
  (server) => server.on("error", (e: NodeJS.ErrnoException) => {
    console.error(e.code === "EADDRINUSE" ? `[server] port ${port} is already in use; is the website already running?` : `[server] ${e.message}`);
    process.exit(1);
  }).listen(port, () => console.log(`[server] http://localhost:${port} (data in ${dataDir})`)),
  (e) => {
    console.error("[server] could not start:", e);
    process.exit(1);
  },
);
