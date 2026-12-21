import { mkdir, rm, symlink } from "node:fs/promises";
import { okAsync, ResultAsync } from "neverthrow";
import { copy, copyTree, DIST, fail, NAME, NODE, nodeArchive, ROOT, run, sequence, STAGE, step } from "./steps.ts";

const ARCHES = ["arm64", "x64"] as const;
const FOLDER = `${STAGE}/mac/${NAME}`;
const APP = `${FOLDER}/${NAME}.app`;
const RES = `${APP}/Contents/Resources`;
export const MAC_OUT = `${DIST}/Pox-Nora-Tracker-mac.dmg`;

/** Node for Apple and Intel chips; start.sh picks the one that matches the Mac it runs on. */
const runtime = (arch: (typeof ARCHES)[number]) => {
  const dir = `node-${NODE}-darwin-${arch}`;
  return nodeArchive(`${dir}.tar.gz`)
    .andThen((tarball) => run("/usr/bin/tar", ["-xzf", tarball, "-C", `${DIST}/cache`, `${dir}/bin/node`]))
    .andThen(() => copy(`${DIST}/cache/${dir}/bin/node`, `${RES}/runtime/${arch}/node`, 0o755));
};

/**
 * A stay-open AppleScript app: its Dock icon shows the tracker is running, clicking it reopens the page, and
 * quitting it stops the tracker. The disk image holds it beside a link to Applications, ready to drag across.
 */
export const buildMac = (app: string): ResultAsync<string, string> =>
  ResultAsync.fromPromise(mkdir(FOLDER, { recursive: true }), fail("mac folder"))
    .andThen(() => { step("Mac: building the app"); return run("/usr/bin/osacompile", ["-s", "-o", APP, `${ROOT}packaging/mac/app.applescript`]); })
    .andThen(() => run("/usr/bin/plutil", ["-replace", "CFBundleIdentifier", "-string", "local.poxnora.tracker", `${APP}/Contents/Info.plist`]))
    .andThen(() => copyTree(app, `${RES}/app`))
    .andThen(() => sequence(["start.sh", "stop.sh"], (s) => copy(`${ROOT}packaging/mac/${s}`, `${RES}/${s}`, 0o755)))
    .andThen(() => { step(`Mac: adding Node ${NODE} for Apple and Intel chips`); return sequence(ARCHES, runtime); })
    .andThen(() => copy(`${ROOT}packaging/mac/Read me.txt`, `${FOLDER}/Read me.txt`))
    .andThen(() => ResultAsync.fromPromise(symlink("/Applications", `${FOLDER}/Applications`), fail("Applications link")))
    .andThen(() => run("/usr/bin/codesign", ["--force", "--deep", "--sign", "-", APP]))
    .andThen(() => ResultAsync.fromPromise(rm(MAC_OUT, { force: true }), fail("remove old disk image")))
    .andThen(() => { step("Mac: making the disk image"); return run("/usr/bin/hdiutil", ["create", "-volname", NAME, "-srcfolder", FOLDER, "-ov", "-format", "UDZO", MAC_OUT]); })
    .andThen(() => okAsync(MAC_OUT));
