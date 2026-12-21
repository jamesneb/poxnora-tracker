import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/;
const parts = [...(LOCAL.test(process.env.SERVER_URL ?? "") ? ["server"] : []), "recorder", "worker"];
const running = parts.map((part) => spawn(process.execPath, [fileURLToPath(new URL(`${part}/main.ts`, import.meta.url))], { stdio: "inherit" }));

const stop = (code: number) => {
  running.forEach((child) => child.kill());
  process.exitCode = code;
};
running.forEach((child) => child.once("exit", (code) => stop(code ?? 0)));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => stop(0));
