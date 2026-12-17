/// <reference types="node" />

import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";

// Preview first. An ancestor of HEAD might have landed with edits during squash.
// In that case the parent is not a safe merge base for replaying the upper layer.
export function syncStack(cwd: string, parent: string, squash: string, apply = false) {
  function git(...args: string[]) {
    return execFileSync("git", ["--no-replace-objects", ...args], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  }

  function commit(ref: string) {
    return git("rev-parse", "--verify", "--end-of-options", ref + "^{commit}");
  }

  const head = commit("HEAD");
  const base = commit("refs/remotes/origin/main");
  const lower = commit(parent);
  const landed = commit(squash);
  const branch = git("symbolic-ref", "--short", "HEAD");

  if (branch === "main" || head === lower || git("status", "--porcelain"))
    throw new Error("Use a clean upper feature branch.");

  git("merge-base", "--is-ancestor", lower, head);
  git("merge-base", "--is-ancestor", landed, base);

  if (git("merge-base", head, base) === base) throw new Error("Already up to date.");

  const [before, extra] = git("show", "-s", "--format=%P", landed).split(" ");

  if (
    !before ||
    extra ||
    git("merge-tree", "--write-tree", before, lower) !== git("rev-parse", landed + "^{tree}")
  )
    throw new Error("The squash does not reproduce the parent. Inspect the merge manually.");

  // Both independent computations must agree on every byte and file mode,
  // including unrelated changes on main. A real content conflict stops here.
  const expected = git("merge-tree", "--write-tree", "--merge-base=" + lower, head, base);

  if (git("merge-tree", "--write-tree", "-Xours", head, base) !== expected)
    throw new Error("Replay differs from the merge. Inspect the merge manually.");

  if (apply) {
    if (
      commit("HEAD") !== head ||
      git("symbolic-ref", "--short", "HEAD") !== branch ||
      commit("refs/remotes/origin/main") !== base ||
      git("status", "--porcelain")
    )
      throw new Error("Checkout changed during preview.");

    git(
      "merge",
      "--no-ff",
      "--no-commit",
      "--no-autostash",
      "--no-overwrite-ignore",
      "-Xours",
      base,
    );

    if (git("write-tree") !== expected || commit("MERGE_HEAD") !== base)
      throw new Error("Unexpected merge result. Inspect the pending merge before committing.");
  }

  return { branch, head, base, expected, applied: apply };
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: { parent: { type: "string" }, squash: { type: "string" }, apply: { type: "boolean" } },
  });

  if (!values.parent || !values.squash)
    throw new Error(
      "Usage: vp run land:sync --parent <old parent> --squash <merged commit> [--apply]",
    );

  process.stdout.write(
    JSON.stringify(syncStack(process.cwd(), values.parent, values.squash, values.apply)) + "\n",
  );
}
