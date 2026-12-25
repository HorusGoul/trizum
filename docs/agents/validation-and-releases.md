# Validation and releases

Read this when validating changes or preparing a PR or release.

## Validation

- Run `vp run check` and `vp run test` for changes.
- Before opening a PR, also run `vp run build`.
- Run these commands from the workspace root. Use `vp run check --fix` when
  applying formatting and lint fixes.
- While iterating, or when asked to check only some files, use these from the
  workspace root. Calling `tsc`, `prettier` or `vitest`
  yourself fails or picks up the wrong configuration.

  | To check               | Run                                                         |
  | ---------------------- | ----------------------------------------------------------- |
  | Format, lint and types | `vp check <files>`                                          |
  | Documents only         | `vp fmt --check <files>`                                    |
  | A PWA or worker test   | `vp run --filter @trizum/pwa test api/log.test.ts`          |
  | Another package        | `vp run --filter @trizum/ui test`, which runs all its tests |
  | A test in `tools/`     | `node --test tools/merge-preflight.test.mts`                |
  | A PWA browser test     | `vp run --filter @trizum/pwa test:e2e e2e/smoke.spec.ts`    |

- Check the affected package's `vite.config.ts`, `package.json`, and README for
  additional validation tasks; run them with `vp run <task-or-script>`.
- For user-facing copy changes, follow the extraction and localization rules
  in [PWA conventions](./pwa.md).
- For persisted model or mutation changes, verify the required
  [Automerge persistence coverage](./coding.md#automerge-persistence-tests).

## Release notes

Create a changeset before opening a PR for user-facing changes. Use the
[creating-changesets skill](../../.agents/skills/creating-changesets/SKILL.md)
for the workflow and version-bump guidance.
