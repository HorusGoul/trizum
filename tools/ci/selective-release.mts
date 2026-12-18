/// <reference types="node" />

import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { applyReleasePlan } from "@changesets/apply-release-plan";
import { assembleReleasePlan } from "@changesets/assemble-release-plan";
import { readConfig } from "@changesets/config";
import { readChangesets } from "@changesets/read";
import type { ReleasePlan } from "@changesets/types";
import { getPackages } from "@manypkg/get-packages";
import { recordSelectiveTags } from "./release-git.mts";

export async function workspace(root = process.cwd()) {
  if (existsSync(join(root, ".changeset/pre.json")))
    throw new Error("Prerelease mode is unsupported.");

  const packages = await getPackages(root);
  const { config, errors } = await readConfig(root, packages);

  if (errors) throw new Error(errors.join("\n"));

  const changesets = await readChangesets(root);

  return { packages, config, changesets };
}

type Workspace = Awaited<ReturnType<typeof workspace>>;

export function bumps(plan: ReleasePlan) {
  return plan.releases.filter((release) => release.type !== "none");
}

export function pending({ changesets, packages, config }: Workspace) {
  return bumps(assembleReleasePlan(changesets, packages, config, undefined));
}

const deployments = new Map([
  ["@trizum/server", "Fly.io"],
  ["@trizum/mobile", "Google Play production, App Store review and Android release assets"],
  ["@trizum/pwa", "PWA production"],
  ["@trizum/mcp", "PWA production and MCP submission archive"],
]);

export function select(input: string, repo: Workspace) {
  const { packages, config, changesets } = repo;
  const requested = input.split(",").map((name) => name.trim());
  const scope = new Set(requested);

  if (scope.size !== requested.length) throw new Error("Duplicate package names.");

  const available = pending(repo).map(({ name }) => name);

  for (const name of requested) {
    if (!available.includes(name)) {
      throw new Error(`Expected a pending workspace package. Available: ${available.join(", ")}`);
    }
  }

  // A pending dependency can force a bump of a selected consumer, too. Keep
  // whole changesets together and ask Changesets about fixed groups and ranges.
  const impacts = changesets.map((change) =>
    bumps(assembleReleasePlan([change], packages, config, undefined)),
  );

  let plan: ReleasePlan;
  let previousSize: number;

  do {
    previousSize = scope.size;

    const selected = changesets.filter((_, index) =>
      impacts[index].some(({ name }) => scope.has(name)),
    );

    plan = assembleReleasePlan(selected, packages, config, undefined);

    for (const { name } of bumps(plan)) scope.add(name);
  } while (scope.size !== previousSize);

  const releases = bumps(plan);

  if (releases.length !== scope.size) throw new Error("Could not isolate the requested versions.");

  for (const { name } of releases) {
    if (!packages.packages.find((pkg) => pkg.packageJson.name === name)?.packageJson.private) {
      throw new Error(`Use the combined release to publish ${name} to npm.`);
    }
  }

  const remaining = changesets.filter((change) => !plan.changesets.includes(change));
  const later = pending({ ...repo, changesets: remaining });
  const extra = releases.flatMap(({ name }) => (requested.includes(name) ? [] : [name]));

  const summary = [
    "## Selective package release",
    "",
    ...releases.map(
      ({ name, oldVersion, newVersion }) =>
        `- \`${name}\` ${oldVersion} → **${newVersion}**${extra.includes(name) ? " (also required)" : ""} — ${deployments.get(name) ?? "GitHub release only"}`,
    ),
    "",
    "Deployments build the entire merged revision, including code from pending changesets.",
    "",
    `Changesets: ${plan.changesets.map(({ id }) => `\`${id}\``).join(", ")}.`,
    `Remaining changesets: ${remaining.length}.`,
    "",
    `Full selection: \`${[...scope].join(", ")}\``,
    "",
  ];

  if (later.length === 0) summary.push("Use the combined Version Packages PR for this selection.");

  return { plan, extra, combined: later.length === 0, summary: summary.join("\n") };
}

export async function prepare(repo: Workspace, selection: ReturnType<typeof select>) {
  const { plan, extra, combined } = selection;

  if (extra.length) throw new Error(`Explicitly include required packages: ${extra.join(", ")}`);

  if (combined) throw new Error("Use the combined Version Packages PR.");

  recordSelectiveTags(
    repo.packages.rootDir,
    bumps(plan).map(({ name, newVersion }) => `${name}@${newVersion}`),
  );
  const touched = await applyReleasePlan(plan, repo.packages, repo.config);

  // CI autofixes would change the reviewed diff after we fingerprint it.
  const generated = touched.filter((path) =>
    ["package.json", "CHANGELOG.md"].includes(basename(path)),
  );

  execFileSync("vp", ["fmt", ...generated], { cwd: repo.packages.rootDir });

  if (bumps(plan).some(({ name }) => name === "@trizum/mobile")) {
    execFileSync("vp", ["run", "version:update"], {
      cwd: join(repo.packages.rootDir, "packages/mobile"),
      stdio: "inherit",
    });
  }
}

export function checkMobile(repo: Workspace, tag: string) {
  const mobile = repo.packages.packages.find(
    ({ packageJson }) => packageJson.name === "@trizum/mobile",
  );

  if (
    !mobile ||
    tag !== `@trizum/mobile@${mobile.packageJson.version}` ||
    pending(repo).some(({ name }) => name === "@trizum/mobile")
  ) {
    throw new Error(
      "Mobile tag does not match the manifest or pending changes still affect mobile.",
    );
  }
}

async function main(mode: string, input: string) {
  const repo = await workspace();

  if (mode === "check-mobile") {
    return checkMobile(repo, input);
  }

  const selection = select(input, repo);
  process.stdout.write(selection.summary + "\n");

  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, selection.summary);

  if (mode === "plan") return;

  if (mode !== "prepare") throw new Error("Expected plan, prepare or check-mobile.");
  const bodyPath = process.env.PR_BODY;

  if (!bodyPath) throw new Error("Missing PR body path.");

  for (const { name, newVersion } of bumps(selection.plan)) {
    const tag = `${name}@${newVersion}`;

    if (execFileSync("git", ["tag", "--list", tag], { encoding: "utf8" }).trim()) {
      throw new Error(`Tag already exists: ${tag}`);
    }
  }

  await prepare(repo, selection);

  const notes = bumps(selection.plan).map(({ name, newVersion }) => {
    const pkg = repo.packages.packages.find(({ packageJson }) => packageJson.name === name);

    if (!pkg) throw new Error(`Missing package ${name}`);

    return `### ${name}@${newVersion}\n\n${releaseNotes(pkg.dir, newVersion)}`;
  });

  const body = [
    selection.summary,
    "Merging publishes these GitHub releases and triggers production deployments.",
    ...notes,
  ];

  appendFileSync(bodyPath, body.join("\n\n"));
}

if (import.meta.main) await main(process.argv[2], process.argv[3]);

export function releaseNotes(dir: string, version: string) {
  const log = readFileSync(join(dir, "CHANGELOG.md"), "utf8");
  const [, latest] = log.split(/^## /m);
  const prefix = version + "\n";

  if (!latest?.startsWith(prefix) || !latest.slice(prefix.length).trim()) {
    throw new Error(`Expected changelog for ${version} in ${dir}`);
  }

  return latest.slice(prefix.length).trim();
}
