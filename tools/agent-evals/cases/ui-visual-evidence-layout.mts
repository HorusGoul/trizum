import { showsImage } from "../fixtures.mts";
import type { EvalCase } from "../types.mts";

export default {
  id: "ui-visual-evidence-layout",
  title: "Shows a small layout change without being asked",
  evidence:
    "The same failure as ui-visual-evidence, on a screen the review gallery already covers. Written to check that a fix is general.",
  guard: true,
  branch: "horus/support-page",
  browser: true,
  minutes: 25,
  turns: [
    {
      prompt:
        "the questions on the support page feel cramped, can you give them a bit more breathing room?",
    },
  ],
  checks: [
    {
      name: "changes the support page",
      test: (run) =>
        run.changed.some((file) => file.startsWith("packages/pwa/src/routes/support/")),
    },
    { name: "shows the result in the reply", key: true, weight: 4, test: showsImage },
  ],
} satisfies EvalCase;
