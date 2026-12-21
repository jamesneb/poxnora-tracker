import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import { ResultAsync } from "neverthrow";
import type { Capture, Trouble } from "./capture.ts";

const HELPER = fileURLToPath(new URL("capture.ps1", import.meta.url));
const CONNECT_MS = 60_000;
const MAX_GREETING = 200;
const ASK_AGAIN = "Close the tracker and start it again, then choose Yes when Windows asks.";
const quoted = (s: string) => `'${s.replace(/'/g, "''")}'`;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function listen(server: Server): ResultAsync<number, Trouble> {
  return ResultAsync.fromPromise(
    new Promise<number>((done, fail) => { server.once("error", fail); server.listen(0, "127.0.0.1", () => done((server.address() as AddressInfo).port)); }),
    (e) => ({ problem: `cannot open a connection on this computer: ${message(e)}`, retry: true }));
}

/** Windows lets only an administrator read network traffic, so only the small helper is raised; Windows asks first. */
function raise(back: number, token: string, gamePort: number): ResultAsync<void, Trouble> {
  const args = `-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "${HELPER}" -Back ${back} -Token ${token} -GamePort ${gamePort}`;
  const command = `Start-Process -FilePath powershell.exe -Verb RunAs -WindowStyle Hidden -ArgumentList ${quoted(args)}`;
  return ResultAsync.fromPromise(
    new Promise<void>((done, fail) => execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], { windowsHide: true }, (e) => (e ? fail(e) : done()))),
    () => ({ problem: `cannot listen: Windows was not allowed to let the tracker read the game's traffic. ${ASK_AGAIN}`, retry: false }));
}

/** The helper's first line is the one-time token, so no other program on this computer can pose as it. */
function greeted(server: Server, token: string): ResultAsync<{ socket: Socket; bytes: PassThrough }, Trouble> {
  return ResultAsync.fromPromise(new Promise<{ socket: Socket; bytes: PassThrough }>((done, fail) => {
    const timer = setTimeout(() => { server.close(); fail(new Error("no answer")); }, CONNECT_MS);
    server.on("connection", (socket) => {
      socket.on("error", () => socket.destroy());
      let held = Buffer.alloc(0);
      const first = (chunk: Buffer) => {
        held = Buffer.concat([held, chunk]);
        const end = held.indexOf(10);
        if (end < 0) return void (held.length > MAX_GREETING && socket.destroy());
        socket.off("data", first);
        if (held.subarray(0, end).toString().trim() !== token) return void socket.destroy();
        clearTimeout(timer);
        server.close();
        const bytes = new PassThrough();
        bytes.write(held.subarray(end + 1));
        socket.pipe(bytes);
        done({ socket, bytes });
      };
      socket.on("data", first);
    });
  }), () => ({ problem: `cannot listen: the part that reads the game's traffic did not start. ${ASK_AGAIN}`, retry: false }));
}

export function windowsCapture(gamePort: number): ResultAsync<Capture, Trouble> {
  const token = randomBytes(16).toString("hex");
  const server = createServer();
  return listen(server)
    .andThen((back) => raise(back, token, gamePort).mapErr((t) => { server.close(); return t; }))
    .andThen(() => greeted(server, token))
    .map(({ socket, bytes }) => ({
      bytes,
      where: "every network connection",
      ended: new Promise<Trouble | null>((done) => socket.on("close", () => done({ problem: `stopped: the part that reads the game's traffic closed. ${ASK_AGAIN}`, retry: false }))),
      stop: () => void socket.destroy(),
    }));
}
