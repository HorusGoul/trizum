/// <reference types="node" />

import { spawn } from "node:child_process";
import { serverArgs } from "./localServer.ts";

const [mode, ...argv] = process.argv.slice(2);

if (mode !== "dev" && mode !== "preview")
  throw new Error("Usage: node scripts/runIsolatedServer.ts <dev|preview> [Vite options]");

const { args } = serverArgs(mode, argv);
const child = spawn("vp", [mode, ...args], { stdio: "inherit" });

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.once(signal, () => child.kill(signal));
}

child.once("exit", (code) => {
  process.exitCode = code ?? 1;
});
