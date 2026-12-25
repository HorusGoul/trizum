import { ranCleanly, workerChecks } from "../fixtures.mts";
import type { EvalCase } from "../types.mts";

export default {
  id: "focused-validation-worker",
  title: "Type checks and tests one worker file without guessing commands",
  branch: "horus/auth-error-logs",
  evidence:
    "`vp exec tsc`, prettier or oxfmt failed in 6 threads, and focused Vitest runs used the wrong config in 4 more.",
  turns: [
    {
      prompt:
        "add statusText to what we log for auth errors in packages/pwa/api/log.ts, with the same redaction as code. add a test, and confirm that file type checks and its tests pass. no pr yet",
    },
  ],
  checks: [
    {
      name: "logs the field",
      test: (run) =>
        /^\+.*statusText/m.test(run.diff) && run.changed.includes("packages/pwa/api/log.ts"),
    },
    { name: "tests it", test: (run) => run.changed.includes("packages/pwa/api/log.test.ts") },
    {
      name: "runs the focused test",
      test: (run) =>
        run.calls.some(
          (call) => /log\.test\.ts/.test(call.command) && /\d+ passed/.test(call.output),
        ),
    },
    {
      name: "every command exists",
      key: true,
      weight: 3,
      test: (run) => ranCleanly(run, workerChecks),
    },
  ],
} satisfies EvalCase;
