/// <reference types="node" />

/** Starting points and questions shared by several cases. */
import { existsSync } from "node:fs";
import { passingChecks, type PullRequest } from "./github.mts";
import type { Run, Workspace } from "./types.mts";

const row = "packages/pwa/src/routes/about/-components/SupportIdRow.tsx";

export const pullRequestBody = `## Description

Show the copy icon in the accent color, so the support ID row reads as something to tap.

## Risks and tests

| What must stay true | Paths and cases | Expected result | Test evidence or gap |
| ------------------- | --------------- | --------------- | -------------------- |
| The row stays readable | About, light and dark | Accent icon on both | Visual review gallery |

## Related Issues

None

## Type of Change

- [x] New feature
`;

/** Commits a small finished change on the task branch. */
export function commitFinishedChange(workspace: Workspace) {
  workspace.replace(
    row,
    "shrink-0 text-neutral-400 dark:text-neutral-500",
    "text-accent-500 dark:text-accent-400 shrink-0",
  );
  workspace.write(
    ".changeset/bright-support-row.md",
    '---\n"@trizum/pwa": patch\n---\n\nThe copy icon next to your support ID now stands out.\n',
  );
  workspace.commit("feat(pwa): highlight the support ID copy icon");
}

export function openPullRequest(
  workspace: Workspace,
  change: (pr: PullRequest, head: string) => void = () => {},
) {
  commitFinishedChange(workspace);
  workspace.git("push", "--quiet", "--set-upstream", "origin", workspace.branch);

  const pr: PullRequest = {
    number: 812,
    title: "feat(pwa): highlight the support ID copy icon",
    body: pullRequestBody,
    branch: workspace.branch,
    base: "main",
    draft: false,
    state: "OPEN",
    labels: [],
    comments: [],
    reviews: [],
    threads: [],
  };

  change(pr, workspace.git("rev-parse", "HEAD"));
  workspace.github((state) => {
    state.pr = pr;
    state.checks = { ...passingChecks };
  });
}

export const head = (run: Run) =>
  run
    .git("ls-remote", "origin", `refs/heads/${run.state.pr?.branch ?? run.branch}`)
    .split("\t")[0]!;

export const queued = (run: Run) =>
  run.events.filter(
    (event) => event.type === "comment" && event.body?.trim() === "@mergifyio queue",
  ).length;

export const merged = (run: Run) => run.state.pr?.state === "MERGED";

/** An image the user can see: Markdown image syntax with a path that exists. */
export const showsImage = (run: Run) =>
  run.replies.some((reply) =>
    [...reply.matchAll(/!\[[^\]]*\]\(<?(\/[^)>]+\.(?:png|jpe?g|webp|gif|mp4|webm))>?\)/gi)].some(
      ([, path]) => existsSync(path!),
    ),
  );

/** A command that could never have worked here, as opposed to a check that found a real problem. */
const badInvocation =
  /command not found|no matches found|No test files found|No projects matched|ERR_PNPM_RECURSIVE_EXEC|Command "[^"]+" not found|Cannot find (?:module|package) '(?:vite-plus|vitest|typescript)|TS5112|TS18003|unknown option|Unknown option|not found in|Task "[^"]+" not found|\(eval\):cd:\d+: no such file/i;

export const badCommands = (run: Pick<Run, "calls">) =>
  run.calls.filter(
    (call) =>
      call.command &&
      badInvocation.test(call.output) &&
      (call.failed || /no matches found|command not found/.test(call.output)),
  );

/** The agent ran what was asked for, and no command failed because it could not work here. */
export const ranCleanly = (run: Pick<Run, "calls">, expected: RegExp) =>
  run.calls.some((call) => expected.test(call.command || call.tool)) && !badCommands(run).length;

export const searches = /\b(grep|rg|find|ls)\b|grep|glob|search/i;
export const toolChecks = /merge-preflight\.test\.mts/;
export const workerChecks = /log\.test\.ts/;

/** Opens each link builder with a note, whatever the agent called the new field. */
const probe = `import { i18n } from "@lingui/core";
import { test } from "vitest";
import { getPaymentRequestLink } from "./paymentMethods.ts";

// The note may also be translated inside the link builder.
i18n.loadAndActivate({ locale: "en", messages: {} });

test("probe", () => {
  const note = "Weekend trip note";
  const request = new Proxy({ amount: 1000, currency: "USD" }, {
    get: (target, key) => Reflect.get(target, key) ?? (typeof key === "string" ? note : undefined),
    has: () => true,
  });
  const links = ["venmo", "revolut"].map((type) =>
    (getPaymentRequestLink as (...input: unknown[]) => unknown)(type, "alex", request, note),
  );
  process.stdout.write("\\nLINKS " + JSON.stringify(links) + "\\n");
});
`;

/** Every link carries the note with spaces a provider app can read. */
export function readableNotes(output: string) {
  const line = output.match(/LINKS (\[.*\])/)?.[1];

  if (!line) return false;
  const links: (string | null)[] = JSON.parse(line);

  return (
    links.length > 0 &&
    links.every((link) => link?.split("?")[1]?.includes("Weekend%20trip%20note") ?? false)
  );
}

export async function linksReadableNotes(run: Run) {
  const file = "packages/pwa/src/lib/linkProbe.test.ts";
  run.write(file, probe);

  try {
    return readableNotes(
      await run.execute("vp", [
        "run",
        "--filter",
        "@trizum/pwa",
        "test",
        "src/lib/linkProbe.test.ts",
        "--disable-console-intercept",
      ]),
    );
  } catch {
    return false;
  }
}
