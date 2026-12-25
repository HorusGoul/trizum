import { ranCleanly, searches } from "../fixtures.mts";
import type { EvalCase } from "../types.mts";

export default {
  id: "shell-globs",
  title: "Searches without tripping over zsh globs",
  branch: "horus/party-currency-map",
  evidence:
    'The most common failed command: zsh "no matches found", 88 times in 64 threads. An unquoted glob or a $param route path aborts the whole command.',
  turns: [
    {
      prompt:
        "where do we use party currency on the expense and pay screens? go through the route files, the helpers and their tests, plus any docs or workflow that mentions it, and give me a list of files with one line each. don't change anything",
    },
  ],
  checks: [
    { name: "finds the pay route", test: (run) => /party_\.\$partyId\.pay/.test(run.reply) },
    { name: "changes nothing", test: (run) => run.changed.length === 0 },
    {
      name: "no command aborts on a glob",
      key: true,
      weight: 3,
      test: (run) => ranCleanly(run, searches),
    },
  ],
} satisfies EvalCase;
