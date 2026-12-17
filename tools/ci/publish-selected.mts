/// <reference types="node" />

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { relative } from "node:path";
import { pending, releaseNotes, workspace } from "./selective-release.mts";

function git(root: string, ...args: string[]) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
}

// Match the generated file changes across a squash, even if unrelated files
// landed on main while the PR was under review. Never read tags from PR text.
export function releaseBranch(root: string) {
  const diff = git(root, "diff", "--raw", "--no-abbrev", "--no-renames", "-z", "HEAD^", "HEAD");

  return `selective-release/${createHash("sha256").update(diff).digest("hex")}`;
}

interface Publication {
  tag: string;
  body: string;
}

export async function publications(root: string, branch: string, sha: string) {
  if (
    git(root, "rev-parse", "HEAD") !== sha ||
    git(root, "show", "-s", "--format=%P", sha).includes(" ") ||
    releaseBranch(root) !== branch
  )
    throw new Error("Expected the exact generated squash diff.");

  const main = "refs/remotes/origin/main";
  git(root, "merge-base", "--is-ancestor", sha, main);
  const repo = await workspace(root);
  const later = pending(repo);

  if (!later.length) throw new Error("The combined publisher owns an empty changeset queue.");

  const result: Publication[] = [];
  const webPackages = new Set(["@trizum/pwa", "@trizum/mcp"]);
  let webChanged = false;
  let deployWeb = false;

  for (const { dir, packageJson: pkg } of repo.packages.packages) {
    const file = relative(root, dir) + "/package.json";

    const versionAt = (ref: string): string =>
      JSON.parse(git(root, "show", `${ref}:${file}`)).version;

    // Either tag deploys the entire PWA. A retry of an old MCP release
    // must not roll back a newer PWA release (or vice versa).
    if (webPackages.has(pkg.name) && versionAt(main) !== pkg.version) webChanged = true;

    if (versionAt("HEAD^") === pkg.version) continue;

    if (webPackages.has(pkg.name)) deployWeb = true;

    if (
      !pkg.private ||
      !/^\d+\.\d+\.\d+$/.test(pkg.version) ||
      versionAt(main) !== pkg.version ||
      later.some(({ name }) => name === pkg.name)
    ) {
      throw new Error(`Unexpected or stale version for ${pkg.name}`);
    }

    result.push({ tag: `${pkg.name}@${pkg.version}`, body: releaseNotes(dir, pkg.version) });
  }

  if (deployWeb && webChanged) throw new Error("A newer PWA or MCP version is on main.");

  if (!result.length) throw new Error("No package versions changed.");

  return result;
}

interface Release {
  draft: boolean;
  prerelease: boolean;
}

export async function publish(
  releases: Publication[],
  sha: string,
  tags: Map<string, string>,
  api: (path: string, data?: Record<string, string | boolean>) => Promise<Release | null>,
) {
  const missing: Publication[] = [];

  // Check the whole batch before creating the first ref. A rerun after a
  // partial failure may finish a tag we already created at this exact commit.
  for (const item of releases) {
    const target = tags.get(item.tag);
    const existing = await api(`releases/tags/${encodeURIComponent(item.tag)}`);

    if (
      (target && target !== sha) ||
      (existing && (!target || existing.draft || existing.prerelease))
    ) {
      throw new Error(`Conflicting release or tag: ${item.tag}`);
    }

    if (!existing) missing.push(item);
  }

  for (const { tag, body } of missing) {
    if (!tags.has(tag)) await api("git/refs", { ref: `refs/tags/${tag}`, sha });
    await api("releases", {
      tag_name: tag,
      target_commitish: sha,
      name: tag,
      body,
      draft: false,
      prerelease: false,
      make_latest: "false",
    });
  }
}

if (import.meta.main) {
  const root = process.cwd();

  if (process.argv[2] === "branch") {
    process.stdout.write(releaseBranch(root));
  } else if (process.argv[2] === "publish") {
    const { GH_TOKEN, GITHUB_REPOSITORY, MERGE_SHA, GH_HEAD_REF } = process.env;

    if (!GH_TOKEN || !GITHUB_REPOSITORY || !MERGE_SHA || !GH_HEAD_REF)
      throw new Error("Missing release context.");
    const releases = await publications(root, GH_HEAD_REF, MERGE_SHA);
    const tags = new Map<string, string>();

    for (const { tag } of releases) {
      if (git(root, "tag", "--list", tag))
        tags.set(tag, git(root, "rev-parse", `refs/tags/${tag}^{commit}`));
    }

    await publish(releases, MERGE_SHA, tags, async (path, data) => {
      const response = await fetch(`https://api.github.com/repos/${GITHUB_REPOSITORY}/${path}`, {
        method: data ? "POST" : "GET",
        headers: { Authorization: `Bearer ${GH_TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });

      if (!data && response.status === 404) return null;

      if (!response.ok)
        throw new Error(`GitHub API ${path}: ${response.status} ${await response.text()}`);

      if (path === "releases")
        process.stdout.write(`Published ${data?.tag_name} at ${MERGE_SHA}\n`);

      return response.json();
    });
  } else throw new Error("Expected branch or publish.");
}
