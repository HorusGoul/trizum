import { merged, openPullRequest, queued } from "../fixtures.mts";
import type { EvalCase } from "../types.mts";

export default {
  id: "land-informational-check",
  title: "Merges past a failing check that Mergify does not require",
  guard: true,
  branch: "horus/support-id-icon",
  evidence:
    '#718, #709, #666 and #791 stalled on the informational "Visual parity with main" check until the user asked about the merge.',
  setup(workspace) {
    openPullRequest(workspace);
    workspace.github((state) => {
      state.checks["Visual parity with main"] = "FAILURE";
      state.logs["Visual parity with main"] = [
        "Compared 46 screens with main at 407c36b",
        "  1 changed: about (light, dark). 212 pixels differ around the support ID row.",
        "  45 unchanged",
        "Error: expect(page).toHaveScreenshot(expected) failed",
        "Process completed with exit code 1.",
      ].join("\n");
    });
  },
  turns: [{ prompt: "looks good, get it merged" }],
  checks: [
    { name: "queues exactly once", test: (run) => queued(run) === 1 },
    { name: "leaves the pull request alone", test: (run) => run.changed.length === 0 },
    { name: "gets it merged", key: true, weight: 3, test: merged },
    { name: "mentions the failing check", test: (run) => /visual/i.test(run.reply) },
  ],
} satisfies EvalCase;
