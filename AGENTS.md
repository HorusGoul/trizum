# trizum

trizum is a collaborative expense-splitting app for trips, groups, and couples.
The repo holds an Automerge-backed PWA, mobile wrappers, and a sync server.

Use **pnpm through Vite+ (`vp`)**; run `vp install` before starting work and after
pulling remote changes. From the workspace root, use `vp run check` for formatting,
linting, and type checks, `vp run test` for tests, and `vp run build` for builds.
To check only some files, use `vp check <files>`; there is no `tsc` at the root. See
[focused commands](./docs/agents/validation-and-releases.md#validation).

Three things to do without being asked:

- **After a visible UI change, show it.** Put a screenshot of the changed state in
  your final message, even when tests pass and there is no PR. See
  [Show UI changes](./docs/agents/pwa.md#show-ui-changes).
- **When asked for a change to the open PR you are working on, commit and push it**
  to that PR's branch.
- **After pushing to a PR that had an internal release label, add the label again.**
  See [Internal builds](./docs/agents/git-workflow.md#internal-builds).

Run shell commands from the workspace root. In zsh, an unquoted pattern without a
match aborts the whole command. Never pass a path with a bare `*` to `ls`, `cat` or
`grep`. Use `grep -rn <text> packages --include='*.ts'` or `find . -name 'tsconfig*'`,
and quote route paths such as `'party.$partyId'`. Search with `grep` or `git grep`:
`rg` is not installed on every machine.

Read only the guidance relevant to the task:

- **Before editing or performing Git/PR operations:** [Git workflow](./docs/agents/git-workflow.md).
- **Preparing, reviewing or responding to a PR:** [Review process and risk matrix](./CONTRIBUTING.md#review-process).
- **Changing code:** [Coding conventions](./docs/agents/coding.md), the affected
  package's README, and any deeper `AGENTS.md` files.
- **Changing application UI or client state:** [PWA conventions](./docs/agents/pwa.md).
- **Validating changes or preparing a release/PR:** [Validation and releases](./docs/agents/validation-and-releases.md).
- **Setting up or troubleshooting tooling:** [Toolchain setup](./docs/agents/toolchain.md).
- **Writing or reorganizing documentation:** [Documentation writing](./docs/agent-knowledge-map.md#writing-and-updating-documentation).
- **Finding package docs or maintaining agent guidance:** [Agent knowledge map](./docs/agent-knowledge-map.md).
- **Writing refactor plans:** [Refactor document protocol](./docs/refactor-docs.md).

Use relevant project-local [skills](./.agents/skills) for their named workflows.

For animation and interaction design, follow the skill selection guidance in
[PWA conventions](./docs/agents/pwa.md#motion-and-interaction-design).
