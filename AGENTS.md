# trizum

trizum is a collaborative expense-splitting app for trips, groups, and couples.
The repo holds an Automerge-backed PWA, mobile wrappers, and a sync server.

Use **pnpm through Vite+ (`vp`)**; run `vp install` before starting work and after
pulling remote changes. From the workspace root, use `vp run check` for formatting,
linting, and type checks, `vp run test` for tests, and `vp run build` for builds.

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
