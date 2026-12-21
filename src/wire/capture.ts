import type { Readable } from "node:stream";
import type { ResultAsync } from "neverthrow";
import { macCapture } from "./capture-mac.ts";
import { windowsCapture } from "./capture-windows.ts";

export const GAME_HOST = "game.poxnora.com";
export const GAME_PORT = 32322;

/** `retry` is false when the person declined access: asking again in a loop would only nag them. */
export type Trouble = { problem: string; retry: boolean };

/**
 * A running capture of what the game server sends this computer, as the pcap bytes `tcpdump -w -` writes.
 * `ended` settles once, when the capture stops for any reason; it never rejects.
 */
export type Capture = { bytes: Readable; where: string; ended: Promise<Trouble | null>; stop: () => void };

export const openCapture = (): ResultAsync<Capture, Trouble> => (process.platform === "win32" ? windowsCapture(GAME_PORT) : macCapture(GAME_HOST, GAME_PORT));
