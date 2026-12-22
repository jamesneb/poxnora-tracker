import type { RecorderStatus, SeenMatch } from "../domain.ts";
import { openCapture, type Trouble } from "./capture.ts";
import { createFramer } from "./frames.ts";
import type { Frame } from "./frames.ts";
import { createPcapReader } from "./pcap.ts";
import { createRecorder } from "./recorder.ts";

/** `waiting` means the capture runs but no packet from the game server has arrived, which a firewall can cause. */
export type Hearing = Exclude<RecorderStatus["state"], "joined-late">;

const RETRY_MS = 60_000;
const RESTART_MS = 1000;

/**
 * Listens to what the game server sends this computer and reports each match when it is over.
 *
 * The capture keeps only traffic from the server, so nothing the player types, their password included, is ever read.
 * It changes and sends nothing. When the person declines access it stops and says so, rather than asking again.
 */
export function listenForMatches(onMatch: (m: SeenMatch) => void, onFrame: (f: Frame) => void, report: (line: string, hearing: Hearing) => void): void {
  let said = "";
  let heardGame = false;
  const sayOnce = (line: string, hearing: Hearing = "cannot-listen") => { if (line !== said) report(line, hearing); said = line; };
  const after = (trouble: Trouble | null) => {
    if (trouble) sayOnce(trouble.problem);
    if (!trouble || trouble.retry) setTimeout(start, trouble ? RETRY_MS : RESTART_MS);
  };

  const start = (): void =>
    void openCapture().match((capture) => {
      const [read, frame, record] = [createPcapReader(), createFramer(), createRecorder()];
      const stop = () => capture.stop();
      process.once("exit", stop);
      if (!heardGame) sayOnce(`started on ${capture.where}, but nothing has arrived from the Pox Nora server yet`, "waiting");
      capture.bytes.on("data", (chunk: Buffer) => {
        const segments = read(chunk);
        if (!segments) return stop();
        if (segments.length === 0) return;
        heardGame = true;
        sayOnce(`listening on ${capture.where}`, "listening");
        const frames = segments.flatMap(frame);
        frames.forEach(onFrame);
        frames.flatMap(record).forEach(onMatch);
      });
      void capture.ended.then((trouble) => { process.off("exit", stop); after(trouble); });
    }, after);
  start();
}
