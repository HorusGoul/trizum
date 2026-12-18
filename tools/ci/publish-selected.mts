/// <reference types="node" />

import { relative } from "node:path";
import { git, releaseBranch } from "./release-git.mts";
import { pending, releaseNotes, workspace } from "./selective-release.mts";

interface Publication {
  tag: string;
  body: string;
  stale?: boolean;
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

  const webChanged = repo.packages.packages.some(
    ({ dir, packageJson: pkg }) =>
      webPackages.has(pkg.name) && versionAt(main, dir) !== pkg.version,
  );

  function versionAt(ref: string, dir: string): string {
    return JSON.parse(git(root, "show", `${ref}:${relative(root, dir)}/package.json`)).version;
  }

  for (const { dir, packageJson: pkg } of repo.packages.packages) {
    if (versionAt("HEAD^", dir) === pkg.version) continue;

    if (
      !pkg.private ||
      !/^\d+\.\d+\.\d+$/.test(pkg.version) ||
      later.some(({ name }) => name === pkg.name)
    ) {
      throw new Error(`Unexpected or stale version for ${pkg.name}`);
    }

    // Either web tag deploys the entire PWA. Only missing releases can
    // redeploy it, so defer rejecting stale versions until after tag checks.
    result.push({
      tag: `${pkg.name}@${pkg.version}`,
      body: releaseNotes(dir, pkg.version),
      stale: webPackages.has(pkg.name) ? webChanged : versionAt(main, dir) !== pkg.version,
    });
  }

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

  const stale = missing.find((item) => item.stale);

  if (stale)
    throw new Error(`Refusing stale deployment for ${stale.tag}. A newer version is on main.`);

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

    if (path === "releases") process.stdout.write(`Published ${data?.tag_name} at ${MERGE_SHA}\n`);

    return response.json();
  });
}
