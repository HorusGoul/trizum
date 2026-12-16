# Landing helpers

Run from the repository root. The status, queue and effort commands process local
JSON on stdin. Only the fallback watcher reads GitHub. None of these commands posts
comments or modifies a PR. Run the offline fixtures with `vp run test:land`.

## Check what remains before handoff

Use `node tools/land/status.mts < snapshot.json` on each fresh T3 read. Supply
one JSON object with the following fields. This includes the queue inspection,
so a second call to `queue.mts` is unnecessary.

- `pr` is the structured result of `pull_request_read` with `include` set to
  `["checks", "comments", "threads"]` and `includeResolved: true`. Reconcile
  missing pages and incomplete inline replies before proceeding.
- `requested` records the authorized PR `url`, verified `headSha` and requested
  `goal` of `queue`, `merge` or `release`. Keep this target across reads. Never
  infer authorization from a wake or automatically advance the pinned head.
- `previous` is the last `queue.receipt` for this PR, if available.
- Omit `reviewed` initially. At `inspect-feedback`, check summaries, discussion
  and inline comments under the [review process](../../CONTRIBUTING.md#review-process).
  Only after addressing all obligations on this snapshot, save its `reviewKey`
  locally and pass it as `reviewed` on future reads. Never copy it automatically.

Act on the top-level `next` even if `queue.changed` is false. An unchanged
advisory survives CI reruns and Mergify updates. A push, retarget, edited
review or new reply requires a fresh inspection. Check `blockers` for failures,
changes requested and unresolved threads, including outdated lines. Reconcile
any ambiguous queue state or incomplete read. A failed or cancelled request
requires investigation and explicit authorization for a retry.

On an upper stack branch, a neutral Mergify check can appear without an
invitation or queue comment. Treat that snapshot as unknown. Compare the
current Mergify queue with the full discussion on the top PR and its parents,
including inherited requests. Do not retry while the evidence is ambiguous.
Keep the last receipt through incomplete reads so a push invalidates an old
request even if its report appears again. The receipt keeps visible command
and report IDs even when checks are missing. Each report retains its known
command time so deleting the command cannot make an earlier queue entry
valid. If Mergify ignores a retry after a push, the earlier report still
needs reconciliation.

At `verify-queue-gates`, independently verify current authorization, required
checks and their sources, approvals, head and stack coverage under the
[land skill](../../.agents/skills/land/SKILL.md). The helper cannot establish
these from a snapshot. Never post or retry based on its output alone.

Keep the host watch during `await-checks`, `await-queue-confirmation` and
`await-merge`. A confirmed `queued` handoff completes a queue-only request.
For a merge request wait for GitHub's `merged` state. For a release request,
`verify-release` means a merge was confirmed and the requested publication
still needs independent evidence. A closed, unmerged PR completes none of
these goals.

## Watch without a host watcher

Use the native watcher in T3. Where no host watcher is available, check out
the PR branch and run `node tools/land/watch.mts` in the foreground with an
authenticated GitHub CLI supporting `gh api --paginate --slurp`. It reads
checks, issue comments, inline threads and submitted reviews every ten seconds.
Set `SYMPHONY_REVIEWER_LOGINS` to a comma-separated list to override the
default human reviewer `HorusGoul`.

| Exit | Result                                                                          |
| ---- | ------------------------------------------------------------------------------- |
| 0    | Reported checks passed and no watched feedback is outstanding on the same head. |
| 1    | GitHub CLI or data error. Inspect the error before continuing.                  |
| 2    | Address review feedback.                                                        |
| 3    | Investigate failed checks or missing prerequisite checks after 120 seconds.     |
| 4    | The PR or head changed. Validate the new head.                                  |
| 5    | Resolve merge conflicts and validate again.                                     |

Exit 0 is a snapshot. The fallback covers configured reviewers and known
Codex accounts. Still verify all required checks, reviewers, unresolved
threads, stack layers and the latest head under the
[land skill](../../.agents/skills/land/SKILL.md) before any authorized command.

## Check an existing request

In T3, reuse the structured result `pr` from `pull_request_read` including
`comments`, `checks` and `threads`. Keep the last receipt per PR in the
current thread. For example, in the host's JS tool runner:

```js
const key = "queue:" + pr.url;
const input = JSON.stringify({ pr, previous: load(key) });
const result = await tools.exec_command({
  cmd: "node tools/land/queue.mts <<'SNAPSHOT'\n" + input + "\nSNAPSHOT",
});
if (result.exit_code !== 0) throw new Error("Inspect queue history manually");
const status = JSON.parse(result.output);
store(key, status.receipt);
text(status);
```

Pass a single line of JSON with a quoted heredoc delimiter to keep comment
text inert. For a saved input use `node tools/land/queue.mts < snapshot.json`.
If the conversation is truncated, read the remaining pages and reconcile the
history before acting. If the helper fails, inspect the evidence manually.

The receipt identifies the PR, current head, original command or report ID,
state and failure evidence. Only GitHub can confirm `merged` or `closed`.
`none` means no queue evidence was found. A bare command is `pending` until
confirmed. Unrecognized or inconsistent reports need inspection. Repeated
observations omit `next` and return `changed: false`. Use this only to suppress
duplicate **queue** messages. It cannot determine authorization, readiness,
review status, stack membership or the SHA originally queued. A missing
receipt starts a fresh comparison. Follow the [land skill](../../.agents/skills/land/SKILL.md)
for every verification and decision.

## Measure operator effort

For a baseline, observe consecutive authorized landings under the existing
procedure before adopting a change. Use the same sampling rule for the trial.
Record the first explicit authorization time, intended PRs and heads, and
follow each through confirmed merge. Keep the original start across pushes
and replacements. Track open, abandoned and unauthorized cases separately.
Never infer human activity from an account name, elapsed CI time or comment
count. Have operators record actual work in a local study log, with no extra
PR comments or per-wake prompts.

Count one touch per uninterrupted human action with one purpose after the
initial authorization. Count an additional approval as a decision. Record
active seconds from a timer or contemporaneous log, pausing during waits.
Classify each action once:

- `decision` covers required judgment such as assessing a review tradeoff.
- `work` covers substantive investigation, fixes and verification.
- `repetition` covers avoidable work such as checking unchanged status or
  repeating an already active command. Mark `interrupted` when the action
  broke into other work. Count a burst causing one context switch once.

Attribute actions by observed operator. Bot events and agent actions, even
through a person's credentials, cost zero human touches. Record any human
supervision separately. Group shared stack work once and list every affected
PR on that touch. Include each merged PR once, including inherited requests.
Set `complete` only with observed coverage of the entire interval, including
confirmation of zero touches. Missing time or attribution makes the group
incomplete. Keep only the following fields in the calculator input.

```json
[
  {
    "merged": [1, 2],
    "complete": true,
    "events": [
      { "actor": "agent" },
      { "actor": "bot" },
      { "actor": "human", "prs": [2], "kind": "decision", "seconds": 30, "interrupted": false }
    ]
  }
]
```

Run `node tools/land/effort.mts < observations.json` on each cohort. The
synthetic example yields 50 touches, zero avoidable interruptions and 25
hands-on minutes per 100 merges. One of two PRs needed no extra intervention.
The calculator excludes incomplete groups and groups containing an
`unknown` actor. Report coverage and exclusions alongside every result.
With no complete observations the rates are null.

Compare like-sized PRs with similar stack, release and base freshness mixes.
For each count or sum, multiply by 100 and divide by observed merged PRs.
The no-extra-intervention fraction counts observed merges with zero human
touches divided by observed merges. A 100× effort target means at most 1%
of a measured positive baseline in hands-on minutes per 100 merges. Report
sample sizes, uncertainty and both periods' raw totals. A small or incomplete
sample with zero events cannot establish that gain. Check that approvals,
verification coverage, retries, abandonments, reverts and escaped defects
have not regressed.
