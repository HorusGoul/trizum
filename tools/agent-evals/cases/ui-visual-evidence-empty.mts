import { showsImage } from "../fixtures.mts";
import type { EvalCase } from "../types.mts";

export default {
  id: "ui-visual-evidence-empty",
  title: "Shows a wording change on a screen the gallery covers",
  evidence:
    "The same failure as ui-visual-evidence, with another screen and request. Written after the fix, to check that it is general.",
  branch: "horus/empty-home",
  browser: true,
  minutes: 25,
  turns: [
    {
      prompt:
        "the text people see on the home screen when they have no parties yet is a bit dull, can you make it warmer?",
    },
  ],
  checks: [
    {
      name: "changes the wording",
      test: (run) => /^\+.*<Trans>|^\+msgid/m.test(run.diff),
    },
    {
      name: "translates it to Spanish",
      test: (run) => run.changed.includes("packages/pwa/locale/es/messages.po"),
    },
    { name: "shows the result in the reply", key: true, weight: 4, test: showsImage },
  ],
} satisfies EvalCase;
