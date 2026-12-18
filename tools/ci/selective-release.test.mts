/// <reference types="node" />

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test, type TestContext } from "node:test";
import { publications, publish } from "./publish-selected.mts";
import {
  checkSelectiveTags,
  pushSource,
  recordSelectiveTags,
  releaseBranch,
} from "./release-git.mts";
import { bumps, checkMobile, prepare, select, workspace } from "./selective-release.mts";

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "selective-release-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();

  const read = (file: string) => readFileSync(join(root, file), "utf8");

  function write(file: string, value: string) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), value);
  }

  function change(id: string, ...names: string[]) {
    write(
      `.changeset/${id}.md`,
      `---\n${names.map((name) => `"@trizum/${name}": patch`).join("\n")}\n---\n\n${id} release notes\n`,
    );
  }

  function commit() {
    git("add", ".");
    git(
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.com",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-qm",
      "fixture",
    );
    const sha = git("rev-parse", "HEAD");
    git("update-ref", "refs/remotes/origin/main", sha);

    return sha;
  }

  git("init", "-q");
  write(".gitignore", "node_modules\n");
  write("pnpm-workspace.yaml", "packages:\n  - packages/*\n");
  write("package.json", JSON.stringify({ name: "root", private: true, version: "0.0.0" }));
  symlinkSync(resolve("node_modules"), join(root, "node_modules"), "dir");
  write(
    ".changeset/config.json",
    JSON.stringify({
      ...JSON.parse(readFileSync(".changeset/config.json", "utf8")),
      changelog: "@changesets/cli/changelog",
      format: false,
    }),
  );

  for (const name of ["server", "mobile", "pwa", "mcp", "ui", "other"]) {
    const dependencies = name === "pwa" ? { "@trizum/ui": "workspace:*" } : {};
    write(
      `packages/${name}/package.json`,
      JSON.stringify({
        name: `@trizum/${name}`,
        version: "2.0.4",
        private: true,
        dependencies,
      }),
    );
  }

  change("independent", "other");

  return { root, change, read, write, git, commit };
}

void test("server-only patch preserves the client queue and publishes only the reviewed 2.0.5 change", async (t) => {
  const { root, change, read, write, git, commit } = fixture(t);
  change("server", "server");
  change("clients", "pwa", "ui");
  write("packages/server/CHANGELOG.md", "# @trizum/server\n\n## 2.0.4\n\nPrevious notes\n");
  commit();
  const repo = await workspace(root);
  const selection = select("@trizum/server", repo);
  assert.match(selection.summary, /Fly.io/);
  assert.deepEqual(selection.extra, []);
  await prepare(repo, selection);
  assert.equal(JSON.parse(read("packages/server/package.json")).version, "2.0.5");
  assert.equal(read(".changeset/last-selective-release.txt"), "@trizum/server@2.0.5\n");
  assert.deepEqual(git("diff", "--name-only").split("\n"), [
    ".changeset/server.md",
    "packages/server/CHANGELOG.md",
    "packages/server/package.json",
  ]);

  const sha = commit();
  const branch = releaseBranch(root);
  const releases = await publications(root, branch, sha);
  assert.equal(releases.length, 1);
  assert.equal(releases[0].tag, "@trizum/server@2.0.5");
  assert.match(releases[0].body, /server release notes/);
  assert.doesNotMatch(releases[0].body, /Previous notes/);
  await assert.rejects(publications(root, branch + "edited", sha), /exact generated/);
  await assert.rejects(publications(root, branch, git("rev-parse", "HEAD^")), /exact generated/);
  write(
    "packages/server/package.json",
    read("packages/server/package.json").replace("2.0.5", "2.0.6"),
  );
  commit();
  git("checkout", "-q", "--detach", sha);
  const stale = await publications(root, branch, sha);
  await assert.rejects(
    publish(stale, sha, new Map(), async () => null),
    /stale/,
  );
});

void test("one or more exact pending names only, leaving the final batch to the normal publisher", async (t) => {
  const { root, change, commit } = fixture(t);
  change("server", "server");
  change("mcp", "mcp");
  commit();
  const repo = await workspace(root);

  for (const input of [
    "",
    "@trizum/server,",
    "server",
    "@trizum/mobile",
    "@trizum/unknown",
    "@trizum/server,@trizum/server",
  ]) {
    assert.throws(() => select(input, repo));
  }

  const both = select("@trizum/server, @trizum/mcp", repo);
  assert.deepEqual(both.extra, []);
  assert.equal(both.combined, false);
  assert.match(both.summary, /PWA production and MCP/);
  const all = select("@trizum/server,@trizum/mcp,@trizum/other", repo);
  await assert.rejects(prepare(repo, all), /combined/);
  await prepare(repo, both);
  const sha = commit();
  const result = await publications(root, releaseBranch(root), sha);
  assert.deepEqual(result.map(({ tag }) => tag).sort(), [
    "@trizum/mcp@2.0.5",
    "@trizum/server@2.0.5",
  ]);
});

void test("only missing web releases can roll back a later PWA deployment", async (t) => {
  const { root, change, read, write, git, commit } = fixture(t);
  change("mcp", "mcp");
  change("server", "server");
  commit();
  const repo = await workspace(root);
  await prepare(repo, select("@trizum/mcp,@trizum/server", repo));
  const sha = commit();
  const branch = releaseBranch(root);
  const pwa = "packages/pwa/package.json";
  write(pwa, read(pwa).replace("2.0.4", "2.0.5"));
  commit();
  git("checkout", "-q", "--detach", sha);
  const batch = await publications(root, branch, sha);
  const posts: Record<string, string | boolean>[] = [];
  const tags = new Map<string, string>();
  const mcp = "@trizum/mcp@2.0.5";

  const api = async (path: string, data?: Record<string, string | boolean>) => {
    if (data) posts.push(data);

    return tags.has(mcp) && path.includes("mcp") ? { draft: false, prerelease: false } : null;
  };

  await assert.rejects(publish(batch, sha, tags, api), /stale deployment for @trizum\/mcp/);
  assert.equal(posts.length, 0);
  tags.set(mcp, sha);
  await publish(batch, sha, tags, api);
  assert.deepEqual(
    posts.map((post) => post.ref ?? post.tag_name),
    ["refs/tags/@trizum/server@2.0.5", "@trizum/server@2.0.5"],
  );
});

void test("an implicit bump pulls in the triggering dependency and all its changesets", async (t) => {
  const { root, change } = fixture(t);
  change("one", "ui");
  change("two", "ui");
  const repo = await workspace(root);
  const selection = select("@trizum/pwa", repo);
  assert.deepEqual(selection.extra.sort(), ["@trizum/mobile", "@trizum/ui"]);
  assert.deepEqual(selection.plan.changesets.map(({ id }) => id).sort(), ["one", "two"]);
  assert.throws(() => checkMobile(repo, "@trizum/mobile@2.0.4"), /pending/);
});

void test("shared changesets, workspace dependents and fixed groups require explicit consent before writes", async (t) => {
  const { root, change, git, commit } = fixture(t);
  change("shared", "server", "ui");
  change("also", "mobile", "mcp");
  commit();
  const repo = await workspace(root);
  const selection = select("@trizum/server", repo);
  assert.deepEqual(selection.extra.sort(), [
    "@trizum/mcp",
    "@trizum/mobile",
    "@trizum/pwa",
    "@trizum/ui",
  ]);
  assert.deepEqual(
    bumps(selection.plan).find(({ name }) => name === "@trizum/pwa")?.changesets,
    [],
  );
  await assert.rejects(prepare(repo, selection), /Explicitly include/);
  assert.equal(git("status", "--porcelain"), "");
  assert.throws(() => checkMobile(repo, "@trizum/mobile@2.0.4"), /pending/);
});

void test("the fixed pair runs the mobile updater after versioning and allows only unrelated work", async (t) => {
  const { root, change, write, read, commit } = fixture(t);
  const mobile = "packages/mobile/package.json";

  const scripts = {
    "version:update": "node -p \"require('./package.json').version\" > native-version",
  };

  write(mobile, JSON.stringify({ ...JSON.parse(read(mobile)), scripts }));
  change("client", "pwa");
  commit();
  const repo = await workspace(root);
  assert.deepEqual(select("@trizum/mobile", repo).extra, ["@trizum/pwa"]);
  await prepare(repo, select("@trizum/mobile,@trizum/pwa", repo));
  assert.equal(read("packages/mobile/native-version").trim(), "2.0.5");
  assert.equal(JSON.parse(read("packages/pwa/package.json")).version, "2.0.5");
  assert.ok(existsSync(join(root, ".changeset/independent.md")));
  const updated = await workspace(root);
  checkMobile(updated, "@trizum/mobile@2.0.5");
  assert.throws(() => checkMobile(updated, "@trizum/mobile@2.0.4"), /tag/);
});

void test("publication preflights every tag, skips published versions and resumes only at the same SHA", async () => {
  const releases = [
    { tag: "@trizum/server@2.0.5", body: "Patch" },
    { tag: "@trizum/mcp@1.2.3", body: "Feature" },
  ];

  const sha = "a".repeat(40);
  const posts: Record<string, string | boolean>[] = [];

  const api = async (path: string, data?: Record<string, string | boolean>) => {
    if (data) posts.push(data);

    return path.includes("server") ? { prerelease: false, draft: false } : null;
  };

  const tags = new Map([
    [releases[0].tag, sha],
    [releases[1].tag, "wrong"],
  ]);

  await assert.rejects(publish(releases, sha, tags, api), /Conflicting/);
  await assert.rejects(
    publish(releases, sha, tags, async () => ({ draft: true, prerelease: false })),
    /Conflicting/,
  );
  assert.equal(posts.length, 0);
  tags.delete(releases[1].tag);
  await publish(releases, sha, tags, api);
  assert.deepEqual(posts, [
    { ref: "refs/tags/@trizum/mcp@1.2.3", sha },
    {
      tag_name: releases[1].tag,
      name: releases[1].tag,
      target_commitish: sha,
      body: "Feature",
      draft: false,
      prerelease: false,
      make_latest: "false",
    },
  ]);
  tags.set(releases[1].tag, sha);
  posts.length = 0;
  await publish(releases, sha, tags, api);
  assert.equal(posts.length, 1);
});

void test("the combined publisher cannot claim a missing selective tag at a later commit", async (t) => {
  const { root, change, git, commit } = fixture(t);
  change("server", "server");
  commit();
  checkSelectiveTags(root);
  const repo = await workspace(root);
  await prepare(repo, select("@trizum/server", repo));
  const squash = commit();
  const tag = "@trizum/server@2.0.5";

  // Finish all remaining changesets with the actual combined version command.
  execFileSync("vp", ["exec", "changeset", "version"], { cwd: root });
  const combined = commit();
  assert.equal((await workspace(root)).changesets.length, 0);
  assert.throws(() => checkSelectiveTags(root), /server@2.0.5/);
  assert.throws(() => recordSelectiveTags(root, ["@trizum/mcp@2.0.5"]), /server@2.0.5/);
  git("tag", tag, combined);
  assert.throws(() => checkSelectiveTags(root), /server@2.0.5/);
  git("tag", "-d", tag);
  git("tag", tag, squash);
  checkSelectiveTags(root);
  recordSelectiveTags(root, ["@trizum/mcp@2.0.5"]);
});

void test("retry PR creation only with the same generated tree and parent", (t) => {
  const { root, git, commit, write } = fixture(t);
  const base = commit();
  write("version", "1.0.1");
  const original = commit();
  const branch = releaseBranch(root);
  const remote = `refs/remotes/origin/${branch}`;
  assert.equal(pushSource(root, branch), "HEAD");
  git("update-ref", remote, original);

  // Recreate the commit with different metadata, as on a new runner.
  const retry = git(
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.com",
    "commit-tree",
    "HEAD^{tree}",
    "-p",
    base,
    "-m",
    "retry",
  );

  git("checkout", "-q", "--detach", retry);
  assert.equal(releaseBranch(root), branch);
  assert.equal(pushSource(root, branch), remote);
  git("update-ref", remote, base);
  assert.throws(() => pushSource(root, branch), /different base or tree/);

  const wrongParent = git(
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.com",
    "commit-tree",
    "HEAD^{tree}",
    "-p",
    original,
    "-m",
    "changed base",
  );

  git("update-ref", remote, wrongParent);
  assert.throws(() => pushSource(root, branch), /different base or tree/);
});
