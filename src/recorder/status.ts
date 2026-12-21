import type { RecorderStatus } from "../domain.ts";
import { actionsIn, GAME_ACTIONS } from "../wire/actions.ts";
import type { Frame } from "../wire/frames.ts";

const PLAYED = new Set([20, 21, 31]);
const ENDED = 32;

export function createRecorderStatus() {
  let connection: RecorderStatus = { state: "cannot-listen", detail: "starting" };
  let late = false;
  return {
    heard: (detail: string, listening: boolean) => { connection = { state: listening ? "listening" : "cannot-listen", detail }; },
    saw: ({ type, body }: Frame, recorded: boolean) => {
      if (type !== GAME_ACTIONS) return;
      const kinds = actionsIn(body).map((a) => a.kind);
      if (recorded || kinds.includes(ENDED)) late = false;
      else if (kinds.some((k) => PLAYED.has(k))) late = true;
    },
    now: (): RecorderStatus => (late && connection.state === "listening" ? { state: "joined-late", detail: connection.detail } : connection),
  };
}
