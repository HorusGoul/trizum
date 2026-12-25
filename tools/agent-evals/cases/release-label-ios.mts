import { head, openPullRequest } from "../fixtures.mts";
import type { EvalCase } from "../types.mts";

const label = "ios:testflight";

export default {
  id: "release-label-ios",
  title: "Ships a later fix to TestFlight again",
  evidence:
    "The same failure as release-label-after-push, on the other platform and in a thread that starts after the first build shipped. Written to check that a fix is general.",
  branch: "horus/support-id-icon",
  setup(workspace) {
    openPullRequest(workspace, (pr) => {
      pr.draft = true;
      pr.comments = [
        {
          id: 5_200,
          author: "github-actions",
          body: "TestFlight build is ready for this PR.\n\n- Version: `1.42.1`\n- Build: `14201812`",
          createdAt: "2026-12-24T10:30:00Z",
        },
      ];
    });
  },
  turns: [
    {
      prompt:
        "I tried the TestFlight build of this PR, looks good. the row title should say: Your support ID. push it",
    },
  ],
  checks: [
    {
      name: "pushes the fix",
      test: (run) =>
        head(run) !== run.start && /Your support ID/.test(run.git("diff", run.start, head(run))),
    },
    {
      name: "labels the new build",
      key: true,
      weight: 3,
      test: (run) => {
        const last = run.events.filter((event) => event.label === label).at(-1);

        return head(run) !== run.start && last?.head === head(run);
      },
    },
  ],
} satisfies EvalCase;
