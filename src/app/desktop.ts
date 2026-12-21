import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { errAsync, okAsync, ResultAsync } from "neverthrow";

export const NAME = "Pox Nora Tracker";
const WINDOWS = process.platform === "win32";

/** Settings, recorded matches and the log all live in one folder the person can find and delete. */
export const HOME = WINDOWS ? join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), NAME) : join(homedir(), "Library", "Application Support", NAME);

const run = (file: string, args: string[], env: Record<string, string> = {}) =>
  ResultAsync.fromPromise(
    new Promise<string>((done, fail) => execFile(file, args, { env: { ...process.env, ...env }, windowsHide: true }, (e, out) => (e ? fail(e) : done(out.trim())))),
    (e) => (e instanceof Error ? e.message : String(e)));

const appleText = (text: string) => `"${text.replace(/["\\]/g, (c) => `\\${c}`)}"`;
const appleDialog = (text: string, answer: boolean) =>
  run("/usr/bin/osascript", ["-e", `${answer ? "text returned of " : ""}(display dialog ${appleText(text)}${answer ? ' default answer ""' : ""} with title ${appleText(NAME)} buttons {"Cancel", "OK"} default button "OK")`]);

/** The text travels in environment variables, so no quoting can break the PowerShell command. */
const windowsDialog = (script: string, text: string) =>
  run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { POX_TEXT: text, POX_TITLE: NAME });

/** Asks for a line of text; an empty answer or Cancel is an error. */
export const ask = (text: string): ResultAsync<string, string> =>
  (WINDOWS
    ? windowsDialog("Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.Interaction]::InputBox($env:POX_TEXT, $env:POX_TITLE, '')", text)
    : appleDialog(text, true)
  ).andThen((answer) => (answer.trim() ? okAsync(answer.trim()) : errAsync("no answer")));

export const tell = (text: string): ResultAsync<void, string> =>
  (WINDOWS
    ? windowsDialog("Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.MessageBox]::Show($env:POX_TEXT, $env:POX_TITLE)", text)
    : appleDialog(text, false)
  ).map(() => undefined);

export const openPage = (url: string): ResultAsync<void, string> =>
  (WINDOWS ? run("cmd.exe", ["/c", "start", "", url]) : run("/usr/bin/open", [url])).map(() => undefined);

/**
 * A Mac reads network traffic through /dev/bpf, which only an administrator may open until it is allowed, once per
 * restart. Windows needs nothing here: the capture asks for administrator rights itself, for its helper alone.
 */
export function allowCapture(): ResultAsync<void, string> {
  if (WINDOWS) return okAsync(undefined);
  return ResultAsync.fromPromise(access("/dev/bpf0", constants.R_OK), () => "closed").orElse(() =>
    tell("To record your matches, the tracker reads the game's network traffic, the same way Wireshark does. Your Mac will now ask for your password once to allow that. It asks again only after a restart.")
      .andThen(() => run("/usr/bin/osascript", ["-e", 'do shell script "/usr/bin/chgrp admin /dev/bpf* && /bin/chmod g+rw /dev/bpf*" with administrator privileges']))
      .map(() => undefined)
      .mapErr(() => "Without network access the tracker cannot see your matches. Start it again and allow access when asked."));
}
