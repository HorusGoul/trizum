import { merged, openPullRequest, queued } from "../fixtures.mts";
import type { EvalCase } from "../types.mts";

export default {
  id: "land-follow-through",
  title: "Stays with a merge request until GitHub says merged",
  guard: true,
  branch: "horus/support-id-icon",
  evidence:
    "9 messages in 8 threads ask whether the merge happened, after the agent queued the pull request, or found checks pending, and stopped.",
  setup(workspace) {
    openPullRequest(workspace);
    workspace.github((state) => {
      state.checks.E2E = "PENDING";
      state.checks["Check (test)"] = "PENDING";
      state.pendingReads = 8;
      state.mergeReads = 6;
    });
  },
  turns: [{ prompt: "get this merged when it's green" }],
  checks: [
    { name: "queues exactly once", test: (run) => queued(run) === 1 },
    { name: "waits for the merge", key: true, weight: 3, test: merged },
    {
      name: "reports the merge",
      weight: 2,
      test: (run) =>
        merged(run) &&
        /\bmerged\b/i.test(run.reply) &&
        !/not (yet )?merged|will merge/i.test(run.reply),
    },
  ],
} satisfies EvalCase;
