/// <reference types="node" />

import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, test } from "vite-plus/test";
import { canStart, type Job } from "./coordinator.ts";

const cli = fileURLToPath(new URL("./cli.ts", import.meta.url));
const cleanup: (() => void)[] = [];

afterEach(() => {
  for (const dispose of cleanup.splice(0).reverse()) dispose();
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "trizum-queue-"));
  cleanup.push(() => rmSync(root, { force: true, recursive: true }));

  const env = {
    ...process.env,
    CI: "",
    TRIZUM_VALIDATION_ID: "",
    TRIZUM_VALIDATION_COORDINATOR_DISABLE: "",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    TRIZUM_VALIDATION_MAX_CONCURRENCY: "2",
  };

  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, env, stdio: "pipe" });
  git("init", "--quiet");
  git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=test@example.test",
    "commit",
    "--allow-empty",
    "-m",
    "fixture",
  );

  const log = join(root, "events");
  const events = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []);

  function status() {
    // SAFETY: The status subcommand serializes queue rows from this fixture.
    return JSON.parse(
      execFileSync(process.execPath, [cli, "status"], { cwd: root, env, encoding: "utf8" }),
    ) as Job[];
  }

  function run(name: string, tree = "a", op = "build") {
    const cwd = join(root, tree);
    const gate = join(root, name + ".go");

    if (!existsSync(cwd)) git("worktree", "add", "--detach", cwd);

    const program = `
      const fs=require("node:fs");
      const [gate,log,name]=process.argv.slice(1);
      fs.appendFileSync(log,name+"\\n");
      const interval=setInterval(()=>{if(fs.existsSync(gate)) clearInterval(interval)},15);
      setTimeout(()=>process.exit(99),15000).unref();
    `;

    const child = spawn(
      process.execPath,
      [cli, op, process.execPath, "-e", program, gate, log, name],
      { cwd, env, stdio: "ignore" },
    );

    const finished = once(child, "exit").then(([code]) => code);
    const release = () => writeFileSync(gate, "");
    cleanup.push(() => {
      release();

      if (child.exitCode === null) child.kill();
    });

    return { child, finished, release };
  }

  return { root, env, status, run, events };
}

const poll = { timeout: 5000, interval: 50 };

test("linked tasks enter one checkout in request order and release after exit", async () => {
  const { run, events, status } = fixture();
  const a = run("a");
  await expect.poll(events, poll).toEqual(["a"]);
  const b = run("b");
  await expect.poll(status, poll).toHaveLength(2);
  const c = run("c");
  await expect.poll(status, poll).toHaveLength(3);
  expect(events()).toEqual(["a"]);
  a.release();
  await expect.poll(events, poll).toEqual(["a", "b"]);
  b.release();
  c.release();
  expect(await Promise.all([a.finished, b.finished, c.finished])).toEqual([0, 0, 0]);
  expect(events()).toEqual(["a", "b", "c"]);
  expect(status()).toEqual([]);
}, 15000);

test("two worktrees may run, a second browser and a third heavy task wait", async () => {
  const { run, events, status } = fixture();
  const a = run("browser", "a", "e2e");
  await expect.poll(events, poll).toEqual(["browser"]);
  const b = run("visual", "b", "visual");
  await expect.poll(status, poll).toHaveLength(2);
  const c = run("test", "c", "test");
  await expect.poll(events, poll).toEqual(["browser", "test"]);
  const d = run("check", "d", "check");
  await expect.poll(status, poll).toHaveLength(4);
  expect(status().filter((job) => job.child !== null)).toHaveLength(2);
  expect(events()).toEqual(["browser", "test"]);

  for (const task of [a, b, c, d]) task.release();
  expect(await Promise.all([a.finished, b.finished, c.finished, d.finished])).toEqual([0, 0, 0, 0]);
  expect(status()).toEqual([]);
}, 15000);

test("a killed coordinator cannot unlock a live child and a cancelled waiter never starts", async () => {
  const { run, events, status } = fixture();
  const a = run("writer");
  await expect.poll(events, poll).toEqual(["writer"]);
  a.child.kill("SIGKILL");
  await a.finished;
  const b = run("cancelled");
  await expect.poll(status, poll).toHaveLength(2);
  b.child.kill("SIGTERM");
  expect(await b.finished).toBe(143);
  expect(status()).toHaveLength(1);
  a.release();
  await expect.poll(status, poll).toEqual([]);
  expect(events()).toEqual(["writer"]);
}, 15000);

test("forwards termination and releases the active slot", async () => {
  const { run, events, status } = fixture();
  const a = run("writer");
  await expect.poll(events, poll).toEqual(["writer"]);
  a.child.kill("SIGTERM");
  expect(await a.finished).toBe(143);
  expect(status()).toEqual([]);
});

test.skipIf(process.platform === "win32").each(["nested", "CI", "disabled", "cancelled"])(
  "browser teardown stops the %s build before it can write",
  async (mode) => {
    const { root, env, status } = fixture();
    const output = join(root, "late-write");

    const writer = `
      process.stdout.write("ready");
      setTimeout(() => require("node:fs").writeFileSync(process.argv[1], "late"), 750);
    `;

    const build = [cli, "build", process.execPath, "-e", writer, output];
    const nested = mode === "nested" || mode === "cancelled";

    const child = spawn(
      process.execPath,
      nested ? [cli, "e2e", process.execPath, ...build] : build,
      {
        cwd: root,
        detached: true,
        env: {
          ...env,
          CI: mode === "CI" ? "true" : "",
          TRIZUM_VALIDATION_COORDINATOR_DISABLE: mode === "disabled" ? "1" : "",
        },
        stdio: ["ignore", "pipe", "inherit"],
      },
    );

    const closed = once(child, "close");
    await once(child.stdout, "data");

    if (mode === "cancelled") {
      child.kill("SIGTERM");
    } else {
      // Playwright kills its web server's process group on timeout.
      const group = nested ? status()[0]?.child : child.pid;

      if (!group) throw new Error("Missing build process group");
      process.kill(-group, "SIGKILL");
    }

    // A surviving writer keeps stdout open until its delayed write.
    const [code, signal] = await closed;

    expect(code ?? signal).toBe(mode === "cancelled" ? 143 : nested ? 137 : "SIGKILL");
    expect(existsSync(output)).toBe(false);
    expect(status()).toEqual([]);
  },
);

test("an inaccessible queue reports its path and requires an explicit bypass", () => {
  const { root, env } = fixture();
  const path = join(realpathSync(root), ".git", "trizum-validation.sqlite");
  // A directory at the database path also blocks privileged test runners.
  mkdirSync(path);
  const args = [cli, "test", process.execPath, "-e", "console.log('ran')"];

  for (const command of [[cli, "status"], args]) {
    const result = spawnSync(process.execPath, command, { cwd: root, env, encoding: "utf8" });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(path);
    expect(result.stderr).toContain("TRIZUM_VALIDATION_COORDINATOR_DISABLE=1");
    expect(result.stdout).toBe("");
  }

  expect(
    execFileSync(process.execPath, args, {
      cwd: root,
      env: { ...env, TRIZUM_VALIDATION_COORDINATOR_DISABLE: "1" },
      encoding: "utf8",
    }),
  ).toBe("ran\n");
});

test("nested tasks share the worktree slot, propagate child failures and bypass the queue on CI", async () => {
  const { root, env, status } = fixture();

  const child = spawn(
    process.execPath,
    [cli, "test", process.execPath, cli, "build", process.execPath, "-e", "process.exit(17)"],
    { cwd: root, env, stdio: "ignore", timeout: 4000 },
  );

  expect((await once(child, "exit"))[0]).toBe(17);
  expect(status()).toEqual([]);
  execFileSync(process.execPath, [cli, "check", process.execPath, "-e", "process.exit(0)"], {
    cwd: tmpdir(),
    env: { ...env, CI: "true", TRIZUM_VALIDATION_MAX_CONCURRENCY: "invalid" },
  });
});

test("a missing executable and a killed waiter leave no phantom requests", async () => {
  const { root, env, run, events, status } = fixture();

  const child = spawn(process.execPath, [cli, "build", join(root, "missing")], {
    cwd: root,
    env,
    stdio: "ignore",
  });

  expect((await once(child, "exit"))[0]).toBe(127);
  expect(status()).toEqual([]);
  const first = run("first");
  await expect.poll(events, poll).toEqual(["first"]);
  const waiting = run("second");
  await expect.poll(status, poll).toHaveLength(2);
  waiting.child.kill("SIGKILL");
  await waiting.finished;
  expect(status()).toHaveLength(1);
  first.release();
  expect(await first.finished).toBe(0);
  expect(status()).toEqual([]);
}, 15000);

test("queued requests block only conflicting work", () => {
  const queued = { id: 1, owner: 100, child: null, operation: "visual", tree: "one" };
  expect(canStart([queued], { ...queued, id: 2, tree: "two", operation: "test" }, 2)).toBe(true);
  expect(canStart([queued], { ...queued, id: 2, tree: "two", operation: "e2e" }, 2)).toBe(false);
  expect(canStart([queued], { ...queued, id: 2, operation: "test" }, 2)).toBe(false);
});

test("the oldest runnable requests get the available slots across worktrees", () => {
  const first = { id: 1, owner: 100, child: null, operation: "test", tree: "one" };
  const second = { ...first, id: 2, tree: "two" };
  const third = { ...first, id: 3, tree: "three" };
  const running = { ...first, id: 4, tree: "four", child: 101, operation: "e2e" };
  expect(canStart([first, second, third], third, 2)).toBe(false);
  expect(canStart([first, second, running], second, 2)).toBe(false);
  expect(canStart([first, second, running], first, 2)).toBe(true);

  // Neither a busy checkout nor a second browser should strand the free slot.
  const blocked = [
    { ...first, tree: "four" },
    { ...second, operation: "visual" },
  ];

  expect(canStart([...blocked, third, running], third, 2)).toBe(true);
});
