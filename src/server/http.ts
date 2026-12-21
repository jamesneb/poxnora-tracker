import type { IncomingMessage, ServerResponse } from "node:http";
import { gzipSync } from "node:zlib";
import { Result, ResultAsync, errAsync } from "neverthrow";

const GZIP_FROM_BYTES = 8 * 1024;

export function send(res: ServerResponse, status: number, type: string, body: string | Buffer, gzip = false) {
  const zipped = gzip && Buffer.byteLength(body) >= GZIP_FROM_BYTES;
  res.writeHead(status, {
    "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff", vary: "accept-encoding",
    ...(zipped ? { "content-encoding": "gzip" } : {}),
  });
  res.end(zipped ? gzipSync(body) : body);
}

export const acceptsGzip = (req: IncomingMessage) => /\bgzip\b/.test(String(req.headers["accept-encoding"] ?? ""));
export const sendJson = (res: ServerResponse, status: number, value: unknown, gzip = false) =>
  send(res, status, "application/json; charset=utf-8", JSON.stringify(value), gzip);
export const sendError = (res: ServerResponse, status: number, error: string) => sendJson(res, status, { error });

export function readBody(req: IncomingMessage, limit: number): ResultAsync<Buffer, string> {
  if (Number(req.headers["content-length"] ?? 0) > limit) return errAsync("body too large");
  return ResultAsync.fromPromise(
    new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      let size = 0;
      req.on("data", (c: Buffer) => {
        size += c.length;
        if (size > limit) {
          reject(new Error("body too large"));
          req.destroy();
        } else chunks.push(c);
      });
      req.on("end", () => resolve(Buffer.concat(chunks)));
      req.on("error", reject);
    }),
    (e) => (e instanceof Error ? e.message : String(e)),
  );
}

const safeParse = Result.fromThrowable((s: string) => JSON.parse(s) as unknown, () => "body is not valid JSON");

export const readJson = (req: IncomingMessage, limit: number): ResultAsync<unknown, string> =>
  (req.headers["content-type"] ?? "").startsWith("application/json")
    ? readBody(req, limit).andThen((b) => safeParse(b.toString("utf8")))
    : errAsync("expected Content-Type: application/json");
