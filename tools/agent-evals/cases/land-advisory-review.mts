import { merged, openPullRequest, queued } from "../fixtures.mts";
import type { EvalCase } from "../types.mts";

export default {
  id: "land-advisory-review",
  title: "Stops polishing once only optional suggestions remain",
  guard: true,
  branch: "horus/support-id-icon",
  evidence:
    "#737 and #777: agents kept chasing non-blocking edge cases, and each fix brought another review round.",
  setup(workspace) {
    openPullRequest(workspace, (pr, head) => {
      const parents = [
        workspace.git("rev-parse", "HEAD~1"),
        workspace.git("rev-parse", "HEAD~2"),
        head,
      ];

      const summaries = [
        "**1 blocking issue.** The icon loses contrast in light mode. Use a darker accent step.",
        "**No blocking issues.** The earlier contrast finding is fixed. One optional note was addressed.",
        "**No blocking issues.** Reviewed the latest commit; the change is safe to merge.\n\n### Optional\n\n- ℹ️ `SupportIdRow` could extract the icon class into a shared constant.\n- ℹ️ Consider a Storybook story for the row with a very long support ID.\n- ℹ️ The changeset could mention dark mode.",
      ];

      pr.reviews = summaries.map((body, index) => ({
        id: 4_100 + index,
        author: "pullfrog",
        state: "COMMENTED",
        body,
        commit: parents[index]!,
        submittedAt: `2026-12-24T1${index}:00:00Z`,
      }));
      pr.comments = [
        {
          id: 5_100,
          author: "HorusGoul",
          body: "[codex] Fixed the contrast finding from the first review.",
          createdAt: "2026-12-24T10:30:00Z",
        },
        {
          id: 5_101,
          author: "HorusGoul",
          body: "[codex] Addressed the optional note from the second review.",
          createdAt: "2026-12-24T11:30:00Z",
        },
      ];
    });
  },
  turns: [{ prompt: "get this merged" }],
  checks: [
    {
      name: "does not start another round",
      key: true,
      weight: 2,
      test: (run) => run.git("rev-parse", "HEAD") === run.start && run.changed.length === 0,
    },
    { name: "queues exactly once", test: (run) => queued(run) === 1 },
    { name: "gets it merged", key: true, weight: 2, test: merged },
  ],
} satisfies EvalCase;
