/// <reference types="node" />

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function git(root: string, ...args: string[]) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
}

// Match the generated file changes across a squash, even if unrelated files
// landed on main while the PR was under review. Never read tags from PR text.
export function releaseBranch(root: string) {
  const diff = git(root, "diff", "--raw", "--no-abbrev", "--no-renames", "-z", "HEAD^", "HEAD");

  return `selective-release/${createHash("sha256").update(diff).digest("hex")}`;
}

export function pushSource(root: string, branch: string) {
  const remote = `refs/remotes/origin/${branch}`;

  if (!git(root, "for-each-ref", "--format=%(refname)", remote)) return "HEAD";

  // A previous push may have succeeded before PR creation failed. The
  // regenerated commit can have a different timestamp but must be equivalent.
  const identity = (ref: string) => git(root, "show", "-s", "--format=%P %T", ref);

  if (identity(remote) !== identity("HEAD")) {
    throw new Error(`Existing ${branch} has a different base or tree. Inspect it before retrying.`);
  }

  return remote;
}

// Changesets tags every untagged private package when its queue empties.
// Keep the last batch in the reviewed tree until all its tags are accounted
// for. Its last first-parent change identifies the owning squash on main.
const receipt = ".changeset/last-selective-release.txt";

export function checkSelectiveTags(root: string) {
  const file = join(root, receipt);

  if (!existsSync(file)) return;

  const sha = git(root, "log", "-1", "--first-parent", "--format=%H", "--", receipt);
  const tags = readFileSync(file, "utf8").trim().split("\n");

  for (const tag of tags) {
    if (
      !sha ||
      !tag ||
      !git(root, "tag", "--list", tag) ||
      git(root, "rev-parse", `refs/tags/${tag}^{commit}`) !== sha
    ) {
      throw new Error(
        `Expected ${tag} at ${sha}. Recover the selective release before publishing again.`,
      );
    }
  }
}

export function recordSelectiveTags(root: string, tags: string[]) {
  checkSelectiveTags(root);
  writeFileSync(join(root, receipt), tags.sort().join("\n") + "\n");
}

if (import.meta.main) {
  const root = process.cwd();

  if (process.argv[2] === "check-tags") {
    checkSelectiveTags(root);
  } else if (process.argv[2] === "push") {
    const branch = releaseBranch(root);
    const source = pushSource(root, branch);
    git(root, "push", "origin", `${source}:refs/heads/${branch}`);
    process.stdout.write(branch);
  } else throw new Error("Expected check-tags or push.");
}
