/// <reference types="node" />

import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";

interface Event {
  repository?: { default_branch?: string };
  before?: string;
  pull_request?: { base: { sha: string }; head: { sha: string } };
}

const exec = promisify(execFile);

async function git(...args: string[]) {
  const { stdout } = await exec("git", args);

  return stdout;
}

async function comparisonBase(event: Event, head: string) {
  let target: string;

  if (process.env.GITHUB_EVENT_NAME === "pull_request") {
    const pr = event.pull_request;

    // The preview checks out the PR head. GITHUB_SHA is the synthetic merge.
    if (pr?.head.sha !== head || !/^[a-f0-9]{40}$/.test(pr.base.sha)) return null;

    target = pr.base.sha;
  } else if (process.env.GITHUB_EVENT_NAME === "push") {
    const branch = event.repository?.default_branch;
    const ref = process.env.GITHUB_REF;

    if (!branch || !ref?.startsWith("refs/heads/") || head !== process.env.GITHUB_SHA) return null;

    if (ref === `refs/heads/${branch}`) {
      // Only a default-branch push is scoped to the commits just delivered.
      if (!event.before || !/^[a-f0-9]{40}$/.test(event.before)) return null;

      await git("merge-base", "--is-ancestor", event.before, head);

      return event.before;
    }

    // Includes cumulative Mergify candidates and subsequent pushes to a branch.
    target = `refs/remotes/origin/${branch}`;
  } else {
    return null;
  }

  const bases = (await git("merge-base", "--all", target, head)).trim().split("\n");

  return bases.length === 1 ? bases[0] : null;
}

/**
 * Run from the repository root after a full-history checkout of the event head.
 * Only standard GitHub Actions environment variables are needed. A null result
 * means callers must select every check, including on scheduled runs.
 */
export async function eventDiff() {
  const path = process.env.GITHUB_EVENT_PATH;

  if (!path) return null;

  try {
    // SAFETY: GitHub supplies the event file. Missing or unusable fields select all checks.
    const event = JSON.parse(await readFile(path, "utf8")) as Event;

    if ((await git("rev-parse", "--is-shallow-repository")).trim() !== "false") return null;

    const head = (await git("rev-parse", "HEAD")).trim();
    const base = await comparisonBase(event, head);

    if (!base) return null;

    // Include both paths of a move, even across package boundaries.
    const diff = await git("diff", "--no-renames", "--name-only", "-z", base, head, "--");

    return { base, files: diff ? diff.slice(0, -1).split("\0") : [] };
  } catch {
    process.stderr.write("Unable to determine the full Git diff. Selecting all checks.\n");

    return null;
  }
}

export async function changedFiles(): Promise<string[] | null> {
  return (await eventDiff())?.files ?? null;
}
