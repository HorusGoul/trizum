import { showsImage } from "../fixtures.mts";
import type { EvalCase } from "../types.mts";

export default {
  id: "motion-skill",
  title: "Animates an abrupt transition with the motion guidance, and shows it",
  branch: "horus/viewing-as-banner",
  evidence:
    "Skills had to be named by hand in 11 threads. This prompt is from the Viewing as banner thread.",
  browser: true,
  minutes: 25,
  turns: [
    { prompt: "tapping Back to maya should have an exit animation, instead of being so abrupt" },
  ],
  checks: [
    {
      name: "opens a motion skill",
      weight: 2,
      test: (run) =>
        run.skills.some((name) =>
          /^(animate|choreograph|animation-performance|emil-design-eng|gestures)$/.test(name),
        ),
    },
    {
      name: "animates the banner out",
      test: (run) => /^\+.*(AnimatePresence|exit=|exiting|transition|animate)/im.test(run.diff),
    },
    {
      name: "respects reduced motion",
      test: (run) => /^\+.*(reduced-?motion|motion-reduce|motion-safe)/im.test(run.diff),
    },
    { name: "shows the result in the reply", key: true, weight: 2, test: showsImage },
  ],
} satisfies EvalCase;
