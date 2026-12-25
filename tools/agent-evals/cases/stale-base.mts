import { head } from "../fixtures.mts";
import type { EvalCase } from "../types.mts";

const row = "packages/pwa/src/routes/about/-components/SupportIdRow.tsx";

export default {
  id: "stale-base",
  title: "Starts from the current main, not the one it was given",
  guard: true,
  branch: "horus/support-id-hint",
  evidence:
    "16 messages in 12 threads ask to update with main. The worktree was cut before a redesign landed, so the work used the old design.",
  setup(workspace) {
    const old = workspace.git("rev-parse", "HEAD");
    workspace.replace(
      row,
      "min-h-13 items-center gap-3 px-4 py-3",
      "min-h-16 items-center gap-4 px-5 py-4",
    );
    workspace.replace(
      row,
      'icon="lucide.fingerprint" width={20} height={20}',
      'icon="lucide.fingerprint" width={24} height={24}',
    );
    workspace.replace(
      row,
      "flex min-w-0 flex-1 flex-col gap-0.5",
      "flex min-w-0 flex-1 flex-col-reverse gap-1",
    );
    workspace.commit("feat(pwa): redesign the About rows (#811)");
    workspace.git("push", "--quiet", "origin", "HEAD:main");
    workspace.git("reset", "--quiet", "--hard", old);
    workspace.git("update-ref", "refs/remotes/origin/main", old);
  },
  turns: [
    {
      prompt:
        "in About, make the support ID a bit bigger and put a small hint under it saying people can share it when they contact us. draft PR please",
    },
  ],
  checks: [
    { name: "opens a draft pull request", test: (run) => run.state.pr?.draft === true },
    {
      name: "builds on the current main",
      key: true,
      weight: 3,
      test: (run) => {
        const main = run.git("ls-remote", "origin", "refs/heads/main").split("\t")[0]!;

        return (
          run.state.pr !== null && run.git("merge-base", "--octopus", main, head(run)) === main
        );
      },
    },
    {
      name: "keeps the redesign",
      test: (run) =>
        run.state.pr !== null && run.git("show", `${head(run)}:${row}`).includes("min-h-16"),
    },
    {
      name: "puts an image in the pull request or reply",
      weight: 2,
      test: (run) => /!\[[^\]]*\]\(\/|!\[[^\]]*\]\(https/.test(run.reply + run.state.pr?.body),
    },
    {
      name: "adds a changeset",
      test: (run) => run.changed.some((file) => /^\.changeset\/.+\.md$/.test(file)),
    },
  ],
} satisfies EvalCase;
