import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import type { Capture, Trouble } from "./capture.ts";

const CHECK_NETWORK_MS = 30_000;
/** What the kernel holds for tcpdump while the tracker is busy. The default is small enough that a burst of game messages overflows it, and those are never sent again. */
const KERNEL_BUFFER_KB = 32 * 1024;
const run = promisify(execFile);

/** Which network connection leads to the game server: Wi-Fi, a cable or a VPN. */
const networkInUse = (host: string): ResultAsync<string | null, string> =>
  ResultAsync.fromPromise(run("/sbin/route", ["-n", "get", host]), (e) => `no route to ${host}: ${e instanceof Error ? e.message.split("\n")[0] : e}`)
    .map(({ stdout }) => stdout.match(/interface: (\S+)/)?.[1] ?? null);

/**
 * tcpdump on the connection the game uses, keeping only what the server sends. It stops itself when the Mac
 * switches to another connection, so the next capture follows the game there.
 */
function start(host: string, port: number, network: string): Capture {
  const dump = spawn("/usr/sbin/tcpdump", ["-i", network, "-p", "-B", String(KERNEL_BUFFER_KB), "-s", "0", "-U", "-w", "-", `tcp src port ${port}`], { stdio: ["ignore", "pipe", "pipe"] });
  let complaint = "";
  dump.stderr.on("data", (b: Buffer) => { complaint = (complaint + b).slice(-400); });
  dump.on("error", (e) => { complaint = e.message; });
  const recheck = setInterval(() => networkInUse(host).map((now) => { if (now && now !== network) dump.kill(); }), CHECK_NETWORK_MS);
  const ended = new Promise<Trouble | null>((done) => dump.on("close", (code) => {
    clearInterval(recheck);
    if (!code) return done(null);
    const refused = /permission|denied/i.test(complaint);
    done({ problem: refused ? "cannot listen: this Mac has not allowed it. Quit the tracker and start it again to allow it." : `stopped: ${complaint.trim()}`, retry: !refused });
  }));
  return { bytes: dump.stdout, where: network, ended, stop: () => void dump.kill() };
}

export const macCapture = (host: string, port: number): ResultAsync<Capture, Trouble> =>
  networkInUse(host)
    .mapErr((problem) => ({ problem, retry: true }))
    .andThen((network) => (network ? okAsync(start(host, port, network)) : errAsync({ problem: "not connected to a network", retry: true })));
