import { mkdir, readFile, rm } from "node:fs/promises";
import { okAsync, ResultAsync } from "neverthrow";
import { copy, copyTree, DIST, fail, NODE, nodeArchive, ROOT, run, sequence, STAGE, step } from "./steps.ts";

const FOLDER = `${STAGE}/windows`;
export const WINDOWS_OUT = `${DIST}/Pox-Nora-Tracker-Setup.exe`;

/** Windows on Arm runs the Intel build, so one Node serves every Windows PC. */
const runtime = () => {
  const dir = `node-${NODE}-win-x64`;
  return nodeArchive(`${dir}.zip`)
    .andThen((zip) => run("/usr/bin/unzip", ["-o", "-j", zip, `${dir}/node.exe`, "-d", `${FOLDER}/runtime`]));
};

const version = () => ResultAsync.fromPromise(readFile(`${ROOT}package.json`, "utf8"), fail("read package.json")).map((t) => String(JSON.parse(t).version ?? "1.0.0"));

/** NSIS builds the setup program on this Mac; it installs for the person alone, so Windows asks for no administrator. */
export const buildWindows = (app: string): ResultAsync<string, string> =>
  ResultAsync.fromPromise(mkdir(FOLDER, { recursive: true }), fail("windows folder"))
    .andThen(() => { step("Windows: gathering the files"); return copyTree(app, `${FOLDER}/app`); })
    .andThen(() => sequence(["start.vbs", "stop.vbs", "Read me.txt"], (f) => copy(`${ROOT}packaging/windows/${f}`, `${FOLDER}/${f}`)))
    .andThen(() => { step(`Windows: adding Node ${NODE}`); return runtime(); })
    .andThen(() => ResultAsync.fromPromise(rm(WINDOWS_OUT, { force: true }), fail("remove old setup")))
    .andThen(version)
    .andThen((v) => { step("Windows: building the setup program"); return run("makensis", ["-V2", `-DSOURCE=${FOLDER}`, `-DOUT=${WINDOWS_OUT}`, `-DVERSION=${v}`, `${ROOT}packaging/windows/installer.nsi`]); })
    .andThen(() => okAsync(WINDOWS_OUT));
