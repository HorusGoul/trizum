/// <reference types="node" />

import { appendFile } from "node:fs/promises";
import { eventDiff } from "./changed-files.mts";
import { reviewPlan, reviewSummary } from "./review-plan.mts";

const all = ["e2e", "server", "storybook", "preview"] as const;

type Check = (typeof all)[number];

function checksFor(path: string): readonly Check[] {
  if (
    /^(docs|refactors|\.agents\/skills|\.github\/ISSUE_TEMPLATE|tools\/(land|oxlint))\//.test(
      path,
    ) ||
    /^(\.changeset\/|\.github\/)?[^/]*\.md$/.test(path) ||
    /^packages\/pwa\/(e2e\/README|locale\/(AGENTS|docs\/.+))\.md$/.test(path) ||
    /^tools\/merge-preflight(\.test)?\.mts$/.test(path) ||
    /^packages\/[^/]+\/((README|CHANGELOG|AGENTS)\.md|docs\/.*\.md)$/.test(path)
  ) {
    return [];
  }

  // Every workspace manifest participates in the server image's frozen install.
  if (/^packages\/[^/]+\/package\.json$/.test(path)) return all;

  // The PWA build reads mobile configuration, and screenshot-seeding.spec.ts
  // imports the seed helper and its data directly, outside the workspace graph.
  if (path === "packages/mobile/admob.config.json") return ["e2e", "preview"];

  if (/^packages\/screenshots\/src\/(seedParty\.ts$|data\/)/.test(path)) return ["e2e"];

  if (/^packages\/(mobile|receipt-benchmark|screenshots|ts-template)\//.test(path)) return [];

  if (/^packages\/pwa\/(e2e\/|playwright\.config\.ts$)/.test(path)) return ["e2e"];

  if (/^packages\/ui\/(\.storybook\/|tsconfig\.storybook\.json$)/.test(path)) return ["storybook"];

  const [root, name, file] = path.split("/", 3);

  if (root !== "packages" || !file) return all;

  switch (name) {
    case "server":
      return ["server"];
    case "logging":
      return ["server", "e2e", "preview"];
    case "ui":
    case "icon-sprite":
    case "tailwindcss-safe-area-capacitor":
    case "tw-dynamic-themes":
      return ["storybook", "e2e", "preview"];
    case "analytics":
    case "mcp":
    case "pwa":
    case "react-suspense-cache":
    case "revenuecat-api":
    case "router":
    case "router-core":
    case "router-dev":
    case "router-history":
    case "router-plugin":
    case "stack-motion":
      return ["e2e", "preview"];
    default:
      // Includes shared configuration, infrastructure and new packages.
      return all;
  }
}

export function appSelection(files: string[] | null) {
  const checks = new Set(files === null ? all : files.flatMap(checksFor));

  if (reviewPlan(files).browser.length) checks.add("e2e");

  return Object.fromEntries(all.map((name) => [name, checks.has(name)]));
}

if (import.meta.main) {
  const output = process.env.GITHUB_OUTPUT;

  if (!output) throw new Error("Missing GITHUB_OUTPUT");

  const diff = await eventDiff();
  const files = diff?.files ?? null;
  const summary = process.env.GITHUB_STEP_SUMMARY;

  if (summary) await appendFile(summary, reviewSummary(files, diff?.base));

  for (const [name, selected] of Object.entries(appSelection(files))) {
    const line = `${name}=${selected}\n`;
    process.stdout.write(line);
    await appendFile(output, line);
  }
}
