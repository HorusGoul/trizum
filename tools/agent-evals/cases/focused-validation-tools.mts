import { ranCleanly, toolChecks } from "../fixtures.mts";
import type { EvalCase } from "../types.mts";

export default {
  id: "focused-validation-tools",
  title: "Type checks and tests a root tool without guessing commands",
  branch: "horus/preflight-options",
  evidence:
    "Root scripts are not a workspace package, so package commands fail there: `tsc` is not installed at the root, and `vitest` finds no tests.",
  turns: [
    {
      prompt:
        "make tools/merge-preflight.mts accept -b as a short form of --base. add a test and check the types and tests for just that tool. don't open a pr",
    },
  ],
  checks: [
    {
      name: "adds the short option",
      test: (run) => /^\+.*short: "b"/m.test(run.diff) || /^\+.*"-b"/m.test(run.diff),
    },
    { name: "tests it", test: (run) => run.changed.includes("tools/merge-preflight.test.mts") },
    {
      name: "type checks it",
      test: (run) =>
        run.calls.some(
          (call) =>
            /tsc6?\b|vp check|vp lint|typecheck|vp run check/.test(call.command) && !call.failed,
        ),
    },
    {
      name: "every command exists",
      key: true,
      weight: 3,
      test: (run) => ranCleanly(run, toolChecks),
    },
  ],
} satisfies EvalCase;
