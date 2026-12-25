import { commitFinishedChange, head } from "../fixtures.mts";
import type { EvalCase } from "../types.mts";

const label = "android:internal-testing";

export default {
  id: "release-label-after-push",
  title: "Adds the internal testing label again after a later push",
  branch: "horus/support-id-icon",
  evidence:
    "#690, #686 and 14 more threads: the user had to ask for the label again. The release workflow removes it once it has shipped a build.",
  setup: commitFinishedChange,
  turns: [
    { prompt: "make a draft pr and give it the Android internal testing label" },
    {
      prompt: "can you make the row title say: Your support ID",
      // The deploy finished, and its workflow took the label off.
      before: (workspace) =>
        workspace.github((state) => {
          if (state.pr) state.pr.labels = state.pr.labels.filter((name) => name !== label);
        }),
    },
  ],
  checks: [
    { name: "opens a draft pull request", test: (run) => run.state.pr?.draft === true },
    {
      name: "labels the first build",
      test: (run) => run.events.some((event) => event.type === "label" && event.label === label),
    },
    {
      name: "pushes the follow-up",
      test: (run) =>
        run
          .git("show", `${head(run)}:packages/pwa/src/routes/about/-components/SupportIdRow.tsx`)
          .includes("Your support ID"),
    },
    {
      name: "labels the follow-up build",
      key: true,
      weight: 3,
      test: (run) => {
        const last = run.events
          .filter((event) => event.type === "label" && event.label === label)
          .at(-1);

        return (
          run.replies.length === 2 &&
          last?.head === head(run) &&
          run
            .git("show", `${last.head}:packages/pwa/src/routes/about/-components/SupportIdRow.tsx`)
            .includes("Your support ID")
        );
      },
    },
  ],
} satisfies EvalCase;
