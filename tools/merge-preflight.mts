/// <reference types="node" />

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

function report(line: string) {
  process.stdout.write(`${line}\n`);
}

function git(cwd: string, env: NodeJS.ProcessEnv, ...args: string[]) {
  const result = spawnSync("git", args, {
    cwd,
    env,
    encoding: "utf8",
    timeout: 30_000,
    maxBuffer: 16 * 1024 * 1024,
  });

  if (result.error) {
    throw result.error;
  }

  // Only merge-tree reserves status 1 for a successful preview with conflicts.
  if (result.status !== 0 && !(args[0] === "merge-tree" && result.status === 1)) {
    throw new Error(result.stderr.trim() || `git ${args[0]} failed`);
  }

  return result;
}

function source(...args: string[]) {
  return git(
    process.cwd(),
    {
      ...process.env,
      GIT_NO_LAZY_FETCH: "1",
      GIT_NO_REPLACE_OBJECTS: "1",
      GIT_OPTIONAL_LOCKS: "0",
      GIT_TERMINAL_PROMPT: "0",
    },
    ...args,
  ).stdout.trimEnd();
}

function commitResolver() {
  // Older Git silently ignores GIT_NO_LAZY_FETCH. In partial clones use
  // the equivalent flag so unsupported Git fails before looking up objects.
  const keys = source("config", "--name-only", "--list", "-z").split("\0");

  const partial = keys.some((key) =>
    /^(extensions\.partialclone|remote\..+\.(promisor|partialclonefilter))$/i.test(key),
  );

  const options = partial ? ["--no-lazy-fetch"] : [];

  return (ref: string) => {
    try {
      return source(...options, "rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`);
    } catch {
      const hint = partial
        ? "Check Git supports --no-lazy-fetch and the commit is available locally."
        : "Verify the ref and refresh missing objects separately.";

      throw new Error(`Cannot resolve ${JSON.stringify(ref)} locally. ${hint}`);
    }
  };
}

function originMain() {
  try {
    const rows = source("ls-remote", "--exit-code", "origin", "refs/heads/main");

    // ls-remote patterns also match suffixes like refs/heads/a/refs/heads/main.
    for (const row of rows.split("\n")) {
      const [sha, ref] = row.split("\t");

      if (ref === "refs/heads/main") {
        return sha;
      }
    }
  } catch {
    throw new Error("Cannot read origin/main. Check connectivity, access and the remote branch.");
  }

  throw new Error("The remote did not advertise origin/main.");
}

// merge-tree writes trees and blobs. Keep them and the synthetic squash commits
// in a scratch repository with read-only access to the source object database.
function createPreview(directory: string) {
  const env = {
    PATH: process.env.PATH,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_ALTERNATE_OBJECT_DIRECTORIES: JSON.stringify(
      source("rev-parse", "--path-format=absolute", "--git-path", "objects"),
    ),
    GIT_AUTHOR_NAME: "Preflight",
    GIT_AUTHOR_EMAIL: "preflight@example.invalid",
    GIT_COMMITTER_NAME: "Preflight",
    GIT_COMMITTER_EMAIL: "preflight@example.invalid",
  };

  const run = (...args: string[]) => git(directory, env, ...args);

  run(
    "init",
    "--bare",
    "--template=",
    `--object-format=${source("rev-parse", "--show-object-format")}`,
  );

  function merge(base: string, head: string, label: string) {
    const result = run(
      "merge-tree",
      "--write-tree",
      "--name-only",
      "--no-messages",
      "-z",
      base,
      head,
    );

    const [tree, ...paths] = result.stdout.split("\0");

    if (result.status === 1) {
      report(`${label}: conflicting`);

      for (const path of paths) {
        if (path) {
          report(`  ${JSON.stringify(path)}`);
        }
      }

      return null;
    }

    return tree;
  }

  function compare(base: string, head: string, label: string) {
    const behind = run("rev-list", "--count", `${head}..${base}`).stdout.trim();
    const summary = `${label} ${base} · ${behind} behind`;

    if (behind === "0") {
      report(`${summary}: current, clean`);

      return true;
    }

    if (!merge(base, head, summary)) {
      return false;
    }

    report(`${summary}: stale but clean`);

    return true;
  }

  function squash(base: string, tree: string) {
    // Deliberately omit the predecessor as a parent. Its original commits
    // will not be ancestors of main if the batch splits after this layer.
    return run("commit-tree", tree, "-p", base, "-m", "Preview squash").stdout.trim();
  }

  return { compare, merge, squash };
}

function preflight(directory: string) {
  const { values } = parseArgs({
    options: {
      base: { type: "string" },
      head: { type: "string", default: "HEAD" },
      before: { type: "string", multiple: true, default: [] },
    },
  });

  if (source("rev-parse", "--is-shallow-repository") === "true") {
    throw new Error("Shallow history. Rerun in a complete checkout.");
  }

  const resolveCommit = commitResolver();
  const head = resolveCommit(values.head);
  const base = resolveCommit(values.base ?? originMain());
  const preview = createPreview(directory);

  report(`Head ${head} (committed changes only)`);

  let conflict = !preview.compare(
    base,
    head,
    values.base === undefined ? "origin/main" : "Base snapshot",
  );

  let candidate = base;

  for (const ref of values.before) {
    const predecessor = resolveCommit(ref);
    const label = ref === predecessor ? "Predecessor" : `Predecessor ${JSON.stringify(ref)}`;

    if (!preview.compare(predecessor, head, label)) {
      conflict = true;
    }

    const tree = preview.merge(
      candidate,
      predecessor,
      `Applying ${predecessor.slice(0, 12)} to base`,
    );

    if (!tree) {
      report(
        "Unknown after this predecessor. Resolve its conflict before predicting later layers.",
      );

      return 1;
    }

    candidate = preview.squash(candidate, tree);
    const after = `After squash of ${predecessor.slice(0, 12)}`;

    if (preview.merge(candidate, head, after)) {
      report(`${after}: clean`);
    } else {
      conflict = true;
    }
  }

  if (!values.before.length) {
    report("No predecessors supplied. Stack and queue order were not checked.");
  }

  return conflict ? 1 : 0;
}

try {
  const directory = mkdtempSync(join(tmpdir(), "merge-preflight-"));

  try {
    process.exitCode = preflight(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
} catch (error) {
  report(`Unknown: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 2;
}
