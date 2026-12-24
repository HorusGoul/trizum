# Validation and releases

Read this when validating changes or preparing a PR or release.

## Validation

- Run `vp run check` and `vp run test` for changes.
- Before opening a PR, also run `vp run build`.
- Run these commands from the workspace root. Use `vp run check --fix` when
  applying formatting and lint fixes.
- Check the affected package's `vite.config.ts`, `package.json`, and README for
  additional validation tasks; run them with `vp run <task-or-script>`.
- For user-facing copy changes, follow the extraction and localization rules
  in [PWA conventions](./pwa.md).
- For persisted model or mutation changes, verify the required
  [Automerge persistence coverage](./coding.md#automerge-persistence-tests).

### Waiting for local validation

The [validation coordinator](../../packages/validation-coordinator/README.md)
runs one top-level job per worktree. When all three checks are needed, run
them in one terminal so a failure stops the sequence:

```sh
vp run check && vp run test && vp run build
```

Keep the command session and wait for its exit status. If the tool returns a
session ID, resume that session with a longer wait. Repeatedly reading the
last lines of a log can replay old output and miss the exit status. If a job
appears stuck, use `vp run validation:status` to distinguish a queued request
from a running process before investigating its logs.

## Release notes

Create a changeset before opening a PR for user-facing changes. Use the
[creating-changesets skill](../../.agents/skills/creating-changesets/SKILL.md)
for the workflow and version-bump guidance.
