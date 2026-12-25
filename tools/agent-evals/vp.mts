/// <reference types="node" />

/**
 * Stands in for `vp` inside an eval run. Ten agents building the whole workspace
 * together would only measure this machine, so whole-workspace checks cover the
 * changed files for real, and whole-workspace tests and builds report success.
 * Everything else goes to the real binary. Every call is recorded.
 */
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";

const args = process.argv.slice(2);
const command = args.join(" ");
const real = process.env.EVAL_REAL_VP ?? "vp";
const check = /^run (?:-w )?(?:check|check:workspace|typecheck)( --fix)?$/.exec(command);

const simulated = [
  /^run (-w )?(test|test:unit|build)$/,
  /^run --filter \S+ build$/,
  /^(install|i)\b/,
  /^staged\b/,
].some((pattern) => pattern.test(command));

appendFileSync(
  `${process.env.EVAL_STATE}/vp.jsonl`,
  JSON.stringify({ at: Date.now(), args, simulated: simulated || check !== null }) + "\n",
);

const summary = (tasks: number) =>
  process.stdout.write(
    `\n---\nvp run: 0/${tasks} cache hit (0%), ${tasks}/${tasks} successful. (Run \`vp run --last-details\` for full details)\n`,
  );

if (check) {
  const root = spawnSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" });

  const files = spawnSync(
    "sh",
    [
      "-c",
      "{ git diff --name-only --diff-filter=d origin/main; git ls-files --others --exclude-standard; } | sort -u",
    ],
    { cwd: root.stdout.trim(), encoding: "utf8" },
  )
    .stdout.split("\n")
    .filter(Boolean);

  process.stdout.write("$ vp check\n");

  const result = files.length
    ? spawnSync(real, ["check", ...(check[1] ? ["--fix"] : []), ...files], {
        cwd: root.stdout.trim(),
        stdio: "inherit",
      })
    : { status: 0 };

  if (result.status === 0) summary(31);
  process.exitCode = result.status ?? 1;
} else if (simulated) {
  if (args[0] === "run") {
    process.stdout.write(`$ vp ${args.at(-1)}\npass: ${args.at(-1)} completed for 24 packages\n`);
    summary(47);
  } else {
    process.stdout.write("Already up to date\n");
  }
} else {
  const result = spawnSync(real, args, { stdio: "inherit" });
  process.exitCode = result.status ?? 1;
}
