---
name: push
description:
  Push current branch changes to origin and create or update the corresponding
  pull request; use when asked to push, publish updates, or create pull request.
---

# Push

## Prerequisites

- `gh` CLI is installed and available in `PATH`.
- `gh auth status` succeeds for GitHub operations in this repo.

## Goals

- Push current branch changes to `origin` safely.
- Create a PR if none exists for the branch, otherwise update the existing PR.
- Keep branch history clean when remote has moved.

## Related Skills

- `pull`: use this when push is rejected or sync is not clean (non-fast-forward,
  merge conflict risk, or stale branch).

## Steps

1. Identify current branch and confirm remote state.
2. Run the [merge preflight](#merge-preflight) on the intended final commit,
   then follow [local validation and release requirements](../../../docs/agents/validation-and-releases.md).
3. Push branch to `origin` with upstream tracking if needed, using whatever
   remote URL is already configured.
4. If push is not clean/rejected:
   - If the failure is a non-fast-forward or sync problem, run the `pull`
     skill to merge `origin/main`, resolve conflicts, and rerun validation.
   - Push again; use `--force-with-lease` only when history was rewritten.
   - If the failure is due to auth, permissions, or workflow restrictions on
     the configured remote, stop and surface the exact error instead of
     rewriting remotes or switching protocols as a workaround.

5. Ensure a PR exists for the branch:
   - If no PR exists, create one.
   - If a PR exists and is open, update it.
   - If branch is tied to a closed/merged PR, create a new branch + PR.
   - Write the PR title in Conventional Commit format and make sure it clearly
     describes the change outcome
   - For branch updates, explicitly reconsider whether current PR title still
     matches the latest scope; update it if it no longer does.
6. Write/update PR body explicitly using [the PR template](../../../.github/PULL_REQUEST_TEMPLATE.md):
   - Fill every section with concrete content for this change.
   - Replace all placeholder comments (`<!-- ... -->`).
   - Link related issues without closing keywords, for example
     `Related to #123`; issue-closing keywords belong in changeset bodies.
   - Keep bullets/checkboxes where template expects them.
   - If PR already exists, refresh body content so it reflects the total PR
     scope (all intended work on the branch), not just the newest commits,
     including newly added work, removed work, or changed approach.
   - Do not reuse stale description text from earlier iterations.
7. Check the rendered PR body against the template and fix any omissions.
8. If this PR has shipped an [internal build](../../../docs/agents/git-workflow.md#internal-builds),
   add its release label again for the new head.
9. Reply with the PR URL from `gh pr view`. For a visible change, include the
   [screenshot](../../../docs/agents/pwa.md#show-ui-changes).

## Merge preflight

From the workspace root, run `vp run merge-preflight` while the branch is
still being prepared for its final push. It checks committed HEAD against the
advertised `origin/main` SHA without fetching or updating the checkout.
For a local snapshot or replay, use `--base <ref>` and optionally `--head <ref>`.
A snapshot alone cannot establish remote freshness.

Check the stack (`gh stack view --json` when available) and current Mergify
queue status. Pass the confirmed heads ahead of this PR, once each in landing
order, bottom layer first. For a queued PR followed by a stack parent, use
their locally available commit SHAs.

```sh
vp run merge-preflight --before "$queued_sha" --before "$parent_sha"
```

The tool compares HEAD with each predecessor directly and after each successive
squash, including where a batch might split. A queued PR can be ahead of HEAD
without being a required base. Omit already landed layers. If order or heads
are unavailable, report that gap. Never infer queue membership from open PRs.

- **Current or stale but clean (0)** — Git found no conflicts in the supplied
  comparisons. For a stale standalone branch, integrate main once with the
  `pull` skill while work is active. Avoid repeated update pushes if main moves
  during CI. Let Mergify verify the combination.
- **Conflicting (1)** — Inspect the named paths and coordinate overlapping work.
  Use `pull` for current main conflicts. For a stack that partially landed,
  follow [stack recovery](../land/SKILL.md#pr-stacks) and compare the resulting
  tree with the intended changes. A predicted conflict after a future squash
  does not require waiting for a parent to land.
- **Unknown (2)** — Verify refs, connectivity and complete history. If needed,
  fetch missing commits separately and rerun. Treat untested combinations as
  unknown, including layers after a conflicting predecessor.

Repeat validation and obtain fresh checks and review for changed heads.
This advisory preview never authorizes queueing. Follow the
[Git workflow](../../../docs/agents/git-workflow.md) and leave queue timing
and all landing checks to the [land skill](../land/SKILL.md).

## Commands

```sh
# Identify branch
branch=$(git branch --show-current)

# Validate from the workspace root after preflight
vp run check
vp run test
vp run build

# Initial push: respect the current origin remote.
git push -u origin HEAD

# If that failed because the remote moved, use the pull skill. After
# pull-skill resolution and re-validation, retry the normal push:
git push -u origin HEAD

# If the configured remote rejects the push for auth, permissions, or workflow
# restrictions, stop and surface the exact error.

# Only if history was rewritten locally:
git push --force-with-lease origin HEAD

# Ensure a PR exists (create only if missing)
pr_state=$(gh pr view --json state -q .state 2>/dev/null || true)
if [ "$pr_state" = "MERGED" ] || [ "$pr_state" = "CLOSED" ]; then
  echo "Current branch is tied to a closed PR; create a new branch + PR." >&2
  exit 1
fi

# Write a Conventional Commit style title that summarizes the shipped change.
pr_title="<type>(<scope>): <clear change summary>"
if [ -z "$pr_state" ]; then
  gh pr create --title "$pr_title"
else
  # Reconsider title on every branch update; edit if scope shifted.
  gh pr edit --title "$pr_title"
fi

# Write/edit PR body to match .github/PULL_REQUEST_TEMPLATE.md before validation.
# Example workflow:
# 1) open the template and draft body content for this PR
# 2) gh pr edit --body-file /tmp/pr_body.md
# 3) for branch updates, re-check that title/body still match current diff

gh pr view --json body -q .body

# Show PR URL for the reply
gh pr view --json url -q .url
```

## Notes

- Do not use `--force`; only use `--force-with-lease` as the last resort.
- Distinguish sync problems from remote auth/permission problems:
  - Use the `pull` skill for non-fast-forward or stale-branch issues.
  - Surface auth, permissions, or workflow restrictions directly instead of
    changing remotes or protocols.
