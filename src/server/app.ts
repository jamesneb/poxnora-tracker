import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { Result, ResultAsync } from "neverthrow";
import { openDecks } from "./deck-store.ts";
import { send } from "./http.ts";
import { openLeaderboard } from "./leaderboard.ts";
import { handleApi, type Ctx } from "./routes.ts";
import { openSeen } from "./seen-store.ts";
import { openPublic } from "./static.ts";
import { openMatches } from "./match-store.ts";
import { openStore } from "./store.ts";

export type Config = { dataDir: string; publicDir: string; token: string; now?: () => Date };
const parseUrl = Result.fromThrowable((raw: string) => new URL(raw, "http://localhost"), () => "malformed address");

export function createApp({ dataDir, publicDir, token, now = () => new Date() }: Config): ResultAsync<Server, string> {
  return ResultAsync.combine([openStore(dataDir), openLeaderboard(join(dataDir, "leaderboard")), openDecks(join(dataDir, "decks")), openSeen(join(dataDir, "seen")), openMatches(join(dataDir, "matches"), now), openPublic(publicDir)]).map(([store, board, decks, seen, matches, pages]) => {
    const ctx: Ctx = { store, decks, seen, matches, board, token, health: { state: "not-seen", detail: "", seenAt: null }, recorder: null, now, overviews: new Map() };
    return createServer((req, res) =>
      parseUrl(req.url ?? "/").match(
        (url) => {
          if (url.pathname === "/healthz") return send(res, 200, "text/plain", "ok");
          if (url.pathname.startsWith("/api/")) return void handleApi(ctx, req, res, url);
          const page = req.method === "GET" ? pages(url.pathname) : null;
          if (!page) return send(res, 404, "text/plain", "not found");
          return void page.match((p) => send(res, 200, p.type, p.body), (e) => send(res, 500, "text/plain", e));
        },
        (e) => send(res, 400, "text/plain", e),
      ),
    );
  });
}
