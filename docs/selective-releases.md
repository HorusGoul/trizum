# Release selected packages

Use [Selective release](../.github/workflows/selective-release.yml) when one or
more private workspace packages are ready and other changesets need to wait.
Use the normal **Version Packages** PR when everything is ready. The selective
workflow refuses to consume the final batch so only one publisher owns it.

## Before running

Configure the repository secret `RELEASE_GITHUB_TOKEN` with a maintainer or
bot token that can read and write contents and pull requests, push the release
branch, and create tags and releases. Keep branch protection on `main`.
The workflow requires this token because the default Actions token would
[suppress the push and release workflows](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow).
Dry runs need no release credential.

**Check what will run in production.** Selection controls version bumps,
changelogs and tags. Deployments build from the merged repository, so code
already on `main` can ship even while its changeset is pending.

| Release tag prefix     | What [Release](../.github/workflows/release.yml) starts                                 |
| ---------------------- | --------------------------------------------------------------------------------------- |
| `@trizum/server@`      | Fly.io deployment                                                                       |
| `@trizum/pwa@`         | PWA production deployment                                                               |
| `@trizum/mcp@`         | PWA production deployment and MCP submission archive                                    |
| `@trizum/mobile@`      | Google Play production, App Store review with automatic release, Android release assets |
| Other private packages | GitHub release only                                                                     |

Both PWA and MCP tags trigger PWA deployment if selected together.

## Prepare and review

1. Open **Actions → Selective release → Run workflow** on `main`. Enter full
   package names separated by commas, such as `@trizum/server` or
   `@trizum/server, @trizum/mcp`. Leave the preview option checked.
2. Review the run summary. The planner includes whole shared changesets, the
   fixed PWA/mobile pair and internal dependency bumps. It repeats until all
   pending changesets affecting those releases are included. A package needs a
   pending bump, which can be implicit. To preview locally from the workspace
   root after `vp install`, run `node tools/ci/selective-release.mts plan @trizum/server`.
3. If every listed package is ready, run again with the **full selection** and
   the preview option unchecked. Additional packages always require explicit
   selection. Only one selective PR may be open at a time. If the branch
   push succeeds but PR creation fails, rerun from the same base. The workflow
   reuses the branch only when its parent and generated tree match. If they
   differ, inspect the branch and remove it only after confirming it is unused.
4. Review the versions, release notes, removed changesets and any Android and
   iOS version edits. Check that `.changeset/last-selective-release.txt` lists
   exactly the proposed tags. Keep the combined PR out of the queue until it
   refreshes and the selective release succeeds.
   If the generated diff needs edits or another affected changeset lands,
   close the selective PR, delete its branch and regenerate it from `main`.
   Use the usual CI, review and Mergify squash queue when ready.

## Publication and recovery

Merging the selective PR authorizes publication. The branch name records a
hash of the generated diff. The publisher checks that diff against the squash
commit on `main`, reads the new versions and changelog entries, and preflights
the tags. It creates stable GitHub releases at that commit without changing
the repository's Latest release. The ordinary push workflow refreshes the
combined PR for the remaining changesets.

If publication fails partway through, rerun the failed **publish** job. It
skips releases already published at that commit and can finish a tag created
there. A newer deployment version on `main` blocks a missing release, including
either PWA or MCP for web deployments. A completed web release does not block
an unrelated server retry. A conflicting tag, changed diff or pending bump for
the same package in the squash stops publication.

Changesets would tag any untagged private version when the combined queue
empties. Before combined publication or the next selective version PR, the
workflow verifies that every tag in `.changeset/last-selective-release.txt`
points at the commit that last changed that file. If this check fails, recover
the selective release first, then rerun the blocked job. If a newer version
makes deployment unsafe, inspect the original squash and deployment history
before restoring any missing Git tag at that squash. Creating a tag alone
does not publish a GitHub release. Never move a published tag or edit the list
to bypass the check.

If deployment alone fails, rerun the failed job in **Release** for that tag.
