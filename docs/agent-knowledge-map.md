# Agent Knowledge Map

This document defines the smallest useful map of agent-facing knowledge in the
`trizum` repo. Use it when locating package guidance or maintaining agent-facing docs; other
tasks can follow the relevant links directly from the root guide.

## Principles

- Executable metadata beats prose. Tool versions and runnable commands belong in
  [`.node-version`](../.node-version), [`package.json`](../package.json), and
  [`vite.config.ts`](../vite.config.ts), not in narrative docs.
- The root guide should route, not explain everything. Package and domain docs
  should hold the details that change with the code.
- Narrow docs beat monoliths. If a rule only matters for one package or one
  workflow, keep it there.
- Placeholder docs are noise. A package doc should either describe the package
  accurately or not exist.

## Writing and Updating Documentation

Apply these rules when adding or editing READMEs, agent instructions, or supporting
guides. Use [What Belongs Where](#what-belongs-where) to choose the destination.

- Search for existing coverage before creating a file. Extend the existing guide
  when it serves the same reader and task; link to it from other entry points.
- Keep each rule or procedure authoritative in one place. A short summary or
  example may help readers, but must not become a second copy of the policy.
- Split by reader task, not by heading or line count. Create a supporting guide
  only when readers can use it independently and skip it for unrelated work.
  Keep short, single-topic documents together.
- Give links a read trigger, such as “Releasing mobile builds,” and make new
  guides reachable from the relevant entry point. Avoid circular mandatory reads.
- Preserve requirements when moving prose. If instructions conflict, ask the
  user which to keep; do not silently choose a policy during reorganization.
- Remove repeated reminders, placeholders, and generic advice. Make vague rules
  concrete when the intended behavior is known; otherwise flag them for the user.
- Keep one-time audits, migration inventories, and decision summaries in the PR
  or conversation unless a maintained document is explicitly requested. Do not
  add a second documentation index merely to describe a reorganization.
- Before finishing, check moved file links and heading anchors, update incoming
  links, and verify that command examples state the correct working directory.
  Check that no unique requirement was lost or duplicated. Inspect release and
  upload examples without executing their side effects just to validate prose.

## Canonical Surfaces

| Surface                                                                                                                                            | Canonical for                                                                                                                | Owner                   | Freshness expectation                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------- | --------------------------------------------------------------------------------------- |
| [`/AGENTS.md`](../AGENTS.md)                                                                                                                       | Minimal repo entry point, workspace commands, and task-based routing                                                         | Repo maintainer         | Update in the same PR when repo-wide workflow, package entry points, or routing changes |
| [`/CONTRIBUTING.md`](../CONTRIBUTING.md#review-process)                                                                                            | PR risk and test matrix, review and feedback handling                                                                        | Repo maintainer         | Update alongside the PR template when review guidance changes                           |
| [`/docs/agent-knowledge-map.md`](./agent-knowledge-map.md)                                                                                         | Source-of-truth map for agent-facing surfaces and ownership model                                                            | Repo maintainer         | Update in the same PR when a surface is added, removed, or re-scoped                    |
| [`/docs/agents/git-workflow.md`](./agents/git-workflow.md)                                                                                         | Branch naming, Git safety, PR titles, merge and deletion authorization                                                       | Repo maintainer         | Update when Git or PR policy changes                                                    |
| [`/docs/agents/coding.md`](./agents/coding.md)                                                                                                     | Cross-package code and critical-logic testing conventions                                                                    | Repo maintainer         | Update when shared coding rules change                                                  |
| [`/docs/agents/pwa.md`](./agents/pwa.md)                                                                                                           | React, client state, localization, and PWA styling conventions                                                               | PWA maintainer          | Update when product conventions change                                                  |
| [`/docs/agents/design-language.md`](./agents/design-language.md)                                                                                   | Color roles, accent usage, elevation, and radii for app and design-system UI                                                 | PWA maintainer          | Update when the visual language changes                                                 |
| [`/docs/agents/toolchain.md`](./agents/toolchain.md)                                                                                               | Setup, toolchain sources of truth, and diagnostics                                                                           | Workspace maintainer    | Update when setup or toolchain behavior changes                                         |
| [`/docs/agents/validation-and-releases.md`](./agents/validation-and-releases.md)                                                                   | Validation requirements and changeset policy                                                                                 | Repo maintainer         | Update when validation or release requirements change                                   |
| [`/.claude/settings.json`](../.claude/settings.json)                                                                                               | Shell behavior for Claude Code in this repo: unmatched zsh globs pass through, and each command starts in the workspace root | Workspace maintainer    | Update when a shell failure keeps recurring across sessions                             |
| [`/tools/agent-evals/README.md`](../tools/agent-evals/README.md)                                                                                   | Testing a change to agent guidance, skills, or tools against past failures                                                   | Workspace maintainer    | Update when a case, simulated service, or option changes                                |
| [`/docs/logging.md`](./logging.md)                                                                                                                 | Repo-wide logging policy, severity guidance, and redaction expectations                                                      | Repo maintainer         | Update in the same PR as repo-wide logging policy or observability expectations change  |
| [`/docs/package-authoring.md`](./package-authoring.md)                                                                                             | Standard workflow and defaults for authoring new workspace packages                                                          | Repo maintainer         | Update in the same PR as new-package conventions or template defaults change            |
| [`/docs/refactor-docs.md`](./refactor-docs.md)                                                                                                     | Protocol for creating, maintaining, and completing refactor planning documents                                               | Repo maintainer         | Update in the same PR as refactor planning conventions change                           |
| [`/docs/renovate.md`](./renovate.md)                                                                                                               | Renovate runner requirements and repo-specific dependency-update behavior                                                    | Workspace maintainer    | Update in the same PR as dependency automation or Renovate runner assumptions change    |
| [`/.node-version`](../.node-version), [`/mise.toml`](../mise.toml), [`/package.json`](../package.json), and [`/vite.config.ts`](../vite.config.ts) | Node version, native-tooling Ruby version, package manager version, Vite+ config, and workspace-level commands               | Workspace maintainer    | Update in the same PR as toolchain or root script changes                               |
| [`/packages/*/package.json`](../packages)                                                                                                          | Package-local scripts and executable package metadata                                                                        | Package maintainer      | Update in the same PR as script or runtime changes                                      |
| [`/packages/pwa/README.md`](../packages/pwa/README.md)                                                                                             | Main app package map, PWA-specific validation, and where common app work lives                                               | PWA maintainer          | Update in the same PR as package structure or workflow changes                          |
| [`/packages/pwa/e2e/README.md`](../packages/pwa/e2e/README.md)                                                                                     | Browser journey harness strategy, seeded-state conventions, and E2E setup seams                                              | PWA maintainer          | Update in the same PR as the Playwright harness shape or setup strategy changes         |
| [`/packages/pwa/locale/AGENTS.md`](../packages/pwa/locale/AGENTS.md)                                                                               | Locale entry point linking terminology, formatting, and language guides                                                      | Localization maintainer | Update in the same PR as translation rules or product terminology changes               |
| [`/packages/mobile/README.md`](../packages/mobile/README.md)                                                                                       | Native wrapper entry point linking setup, lifecycle, monetization, signing, and releases                                     | Mobile maintainer       | Update in the same PR as mobile setup or release workflow changes                       |
| [`/packages/server/README.md`](../packages/server/README.md)                                                                                       | Sync server package map and validation; deployment runbook in package docs                                                   | Server maintainer       | Update in the same PR as server structure, run flow, or deployment assumptions change   |
| [`/packages/mcp/README.md`](../packages/mcp/README.md)                                                                                             | MCP tools, ChatGPT widget, shared-link access, retries, and connection setup                                                 | Integration maintainer  | Update when tool contracts, persistence, or setup changes                               |
| [`/packages/screenshots/README.md`](../packages/screenshots/README.md)                                                                             | Store-screenshot workflow and Fastlane handoff details                                                                       | Release maintainer      | Update in the same PR as screenshot capture or organization flow changes                |
| [`/.agents/skills/*/SKILL.md`](../.agents/skills)                                                                                                  | Named, reusable workflows with tool-specific procedures                                                                      | Skill owner             | Update in the same PR as the workflow, tools, or assumptions change                     |

Until the repo has formal code ownership, the maintainer who changes one of
these surfaces in a PR is responsible for keeping its adjacent agent-facing docs
current.

The internal design system lives in [`packages/ui/README.md`](../packages/ui/README.md).
Read it when changing shared components, themes, package localization, or Storybook.

The analytics package map and design rationale live in
[`packages/analytics/README.md`](../packages/analytics/README.md).
Use [the analytics-events skill](../.agents/skills/analytics-events/SKILL.md) when
adding or changing product flows; approved names and trigger meanings live in
[`packages/analytics/src/events.ts`](../packages/analytics/src/events.ts).

Use the [automerge-testing skill](../.agents/skills/automerge-testing/SKILL.md)
when changing persisted document shapes or form/serializer/mutation write paths;
the required coverage lives in [coding conventions](./agents/coding.md#automerge-persistence-tests).

## What Belongs Where

### Root `AGENTS.md`

Keep only:

- a one-sentence project description,
- the package manager and non-standard workspace commands,
- instructions that apply to every task,
- links to focused guides with explicit read triggers.

Do not keep:

- duplicated Node or pnpm versions,
- long package-specific setup instructions,
- task-specific command recipes that already live in a skill,
- placeholder package descriptions copied from templates.

### Package READMEs

Use package docs for:

- when that package matters,
- the main directories or files to inspect first,
- package-specific validation commands,
- generated-file warnings or package-local traps.

Do not use package docs for:

- repo-wide branching or PR policy,
- global tool versions,
- deep workflow scripts that are better expressed as a skill.

For longer package READMEs, keep the purpose, key files, local validation, and
links with task triggers in the entry point. Move setup, deployment, and feature
contracts into that package's `docs/` directory. Keep short, single-topic
READMEs self-contained.

### Subdirectory `AGENTS.md`

Create or keep these only for domain-specific rules that are easy to forget and
hard to infer from code. The existing locale guide is the model to copy:
specific, scoped, and durable.

### Skills

Move repeated, named workflows into skills when the procedure is stable but
still human-invoked. Skills are the right place for tool usage patterns such as
browser automation, PR push flow, or changeset creation.

### Scripts and CI

If a rule can be enforced mechanically, prefer a script, generated file, or CI
check. Docs should explain the rule, not be the only place it lives.

### Cross-Cutting Repo Policies

Use `docs/agents/*.md` for the focused coding, PWA, toolchain, validation, and
Git guidance linked from the root guide. Each file states when it applies;
agents should not load the whole directory for every task.

Other stable policies keep their existing `docs/*.md` paths, such as
[logging](./logging.md), [package authoring](./package-authoring.md), and
[refactor planning](./refactor-docs.md). Keep project-local workflow procedures
in `.agents/skills` rather than duplicating them in these documents.

## Default Read Path

1. Read [`/AGENTS.md`](../AGENTS.md).
2. Follow only the links whose task triggers apply.
3. For package work, read that package's README and any deeper `AGENTS.md` in
   the affected domain.
4. Read the relevant skill when the task matches its workflow.
5. Consult the package's `vite.config.ts` and `package.json` for exact commands.

This map is a lookup and maintenance reference, not a mandatory second read.
The screenshots, mobile, and server READMEs are specialist entry points; read
them when working in those areas.

## When A Rule Graduates To Automation

Use this progression:

1. Keep a rule in documentation when the policy is still changing or the work
   needs meaningful human judgment.
2. Promote the rule to a skill when the same ordered steps show up across about
   three or more tasks or PRs, the trigger is easy for a human to recognize,
   and the workflow benefits from a shared playbook.
3. Promote the rule from documentation or skill into automation when:
   - the trigger is objective,
   - inputs can be discovered from repo or task state,
   - the steps are deterministic,
   - success or failure can be verified mechanically,
   - and the failure mode is safe to surface without hidden judgment.

Examples in this repo:

- Toolchain versions belong in [`.node-version`](../.node-version),
  [`mise.toml`](../mise.toml),
  [`package.json`](../package.json), and [`vite.config.ts`](../vite.config.ts),
  not in `AGENTS.md`.
- Changeset creation belongs in
  [`.agents/skills/creating-changesets/SKILL.md`](../.agents/skills/creating-changesets/SKILL.md)
  because the trigger is repo-wide and the workflow is ordered, repeatable, and
  a good fit for agent execution.
- Validation that can be enforced in CI should eventually stop relying on prose
  reminders alone.
