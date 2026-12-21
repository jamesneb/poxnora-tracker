import { mkdir, rm } from "node:fs/promises";
import { ResultAsync } from "neverthrow";
import { buildMac } from "./package/mac.ts";
import { fail, stageApp, STAGE, step } from "./package/steps.ts";
import { buildWindows } from "./package/windows.ts";

await ResultAsync.fromPromise(rm(STAGE, { recursive: true, force: true }).then(() => mkdir(STAGE, { recursive: true })), fail("prepare dist"))
  .andThen(() => { step("copying the tracker"); return stageApp(); })
  .andThen((app) => buildMac(app).andThen((mac) => buildWindows(app).map((win) => [mac, win])))
  .match((made) => console.log(`Done:\n${made.map((f) => `  ${f}`).join("\n")}`), (e) => { console.error(e); process.exitCode = 1; });
