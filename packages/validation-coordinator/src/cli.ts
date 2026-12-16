#!/usr/bin/env node
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { constants } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { openQueue, queuePath } from "./coordinator.ts";

const [operation, command, ...args] = process.argv.slice(2);
const signals = ["SIGHUP", "SIGINT", "SIGTERM"] as const;
let grouped = false;
let child: ChildProcess | undefined;
let interrupted: NodeJS.Signals | undefined;

function forward(signal: NodeJS.Signals) {
  interrupted = signal;

  if (!child?.pid) return;

  try {
    if (grouped) process.kill(-child.pid, signal);
    else child.kill(signal);
  } catch {
    // The process may already have exited.
  }
}

function launch(token?: string) {
  // Only a slot owner needs its own process group. Playwright must be able
  // to tear down nested and bypassed builds together with its web server.
  grouped = token !== undefined && process.platform !== "win32" && !process.stdin.isTTY;
  child = spawn(command!, args, {
    stdio: "inherit",
    detached: grouped,
    env: token ? { ...process.env, TRIZUM_VALIDATION_ID: token } : process.env,
  });

  // Even a failed spawn reports its error asynchronously.
  child.on("error", (error) => process.stderr.write(error.message + "\n"));

  return child.pid ?? 0;
}

async function finish() {
  if (!child?.pid) return 127;

  await once(child, "exit");
  const signal = interrupted ?? child.signalCode;

  return signal ? 128 + constants.signals[signal] : (child.exitCode ?? 1);
}

async function main() {
  if (operation === "status") {
    const queue = openQueue();
    process.stdout.write(JSON.stringify(queue.status(), null, 2) + "\n");
    queue.close();

    return 0;
  }

  if (!command || !operation)
    throw new Error("Usage: trizum-validate status | <operation> <command> [args...]");

  for (const signal of signals) process.on(signal, () => forward(signal));

  const ci = process.env.CI;

  if (
    (ci && ci !== "false" && ci !== "0") ||
    process.env.TRIZUM_VALIDATION_COORDINATOR_DISABLE === "1"
  ) {
    launch();

    return finish();
  }

  const capacity = Number(process.env.TRIZUM_VALIDATION_MAX_CONCURRENCY ?? "2");

  if (!Number.isSafeInteger(capacity) || capacity < 1)
    throw new Error("Invalid validation concurrency");

  const queue = openQueue();
  const inherited = process.env.TRIZUM_VALIDATION_ID;

  if (inherited && queue.owns(inherited)) {
    queue.close();
    launch();

    return finish();
  }

  const token = randomUUID();
  const id = queue.enqueue(token, operation);

  try {
    let announced = false;

    while (!interrupted) {
      if (queue.start(id, capacity, () => launch(token))) return await finish();

      if (!announced) {
        process.stderr.write(
          `[validation] Queued ${operation} #${id}. Inspect with vp run validation:status\n`,
        );
        announced = true;
      }

      await delay(150);
    }

    return 128 + constants.signals[interrupted];
  } finally {
    queue.release(id);
    queue.close();
  }
}

try {
  process.exitCode = await main();
} catch (error) {
  if (!(error instanceof Error && "code" in error && error.code === "ERR_SQLITE_ERROR"))
    throw error;

  process.stderr.write(
    `Validation queue ${queuePath()}: ${error.message}\n` +
      "If Git metadata is read-only, run one task at a time with TRIZUM_VALIDATION_COORDINATOR_DISABLE=1.\n",
  );
  process.exitCode = 1;
}
