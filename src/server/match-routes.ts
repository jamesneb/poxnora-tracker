import type { IncomingMessage, ServerResponse } from "node:http";
import { championTable, usualMetrics } from "../match/career.ts";
import { RecorderStatusSchema } from "../domain.ts";
import { MATCH_ID, MatchPartSchema } from "../match/events.ts";
import { METRICS } from "../match/metrics.ts";
import { sendError, sendJson } from "./http.ts";
import { body, type Ctx } from "./routes.ts";

const PART_LIMIT = 8 * 1024 * 1024;
const STATUS_LIMIT = 4 * 1024;
const RECORDER_SILENT_MS = 15_000;

const recorderNow = ({ recorder, now }: Ctx) =>
  recorder && now().getTime() - recorder.seenAt < RECORDER_SILENT_MS ? { state: recorder.state, detail: recorder.detail } : { state: "off", detail: "" };

export function matchRoute(c: Ctx, res: ServerResponse, url: URL, gzip: boolean): Promise<void> | void {
  if (url.pathname === "/api/matches") {
    const matches = c.matches.digests();
    return sendJson(res, 200, { matches, champions: championTable(matches), definitions: METRICS, live: c.matches.live(), recorder: recorderNow(c) }, gzip);
  }
  const asked = url.pathname.match(/^\/api\/matches\/([^/]+)$/)?.[1];
  const id = asked === "live" ? c.matches.live() : asked;
  if (asked === "live" && !id) return sendJson(res, 200, { waiting: true, recorder: recorderNow(c) });
  if (!id || !MATCH_ID.test(id)) return sendError(res, 404, "no such match");
  const version = `${id}:${c.matches.version(id)}`;
  if (url.searchParams.get("version") === version) return sendJson(res, 200, { unchanged: true, recorder: recorderNow(c) });
  return c.matches.open(id).match(
    (match) => (match ? sendJson(res, 200, { version, match, live: c.matches.live() === id, usual: usualMetrics(c.matches.digests(), match.startedAt), recorder: recorderNow(c) }, gzip) : sendError(res, 404, "no such match")),
    (e) => sendError(res, 500, e),
  );
}

export const matchPart = (c: Ctx, req: IncomingMessage, res: ServerResponse) =>
  body(req, MatchPartSchema, PART_LIMIT).andThen((part) => c.matches.add(part)).match((have) => sendJson(res, 200, { have }), (e) => sendError(res, 400, e));

export const recorderSeen = (c: Ctx, req: IncomingMessage, res: ServerResponse) =>
  body(req, RecorderStatusSchema, STATUS_LIMIT).match(
    (status) => {
      c.recorder = { ...status, seenAt: c.now().getTime() };
      sendJson(res, 200, { saved: true });
    },
    (e) => sendError(res, 400, e),
  );
