# Agent evals

These evals replay mistakes that coding agents kept making in this repository and
score whether they still make them. Each run is a real Claude Code, Codex or
Antigravity session in a disposable copy of the workspace, on the signed-in
subscription.

They need macOS, the signed-in CLI of each agent you run (`claude`, `codex` or `agy`), and an installed workspace (`vp install`).

## Run them

From the workspace root:

```sh
node tools/agent-evals/run.mts --list
node tools/agent-evals/run.mts land-follow-through
node tools/agent-evals/run.mts --arm main --arm current --repeat 3
```

- Name cases to run only those. The default is every case.
- `--arm` picks the setup to test. `current` is the working tree, including
  uncommitted edits. Anything else is a Git ref. Repeat it to compare.
- `--agent` is `claude` (the default), `codex` or `antigravity`. Repeat it to run several.
- `--repeat` defaults to 1. Agents vary between runs, so use at least 3 before
  you trust a difference.
- `--parallel` defaults to 5. Cases that open the app also build it, so a higher
  number can make them time out.
- `--model` defaults to `claude-opus-5-6`, `gpt-6.3-astra` or `gemini-4-neon`, and
  `--effort` to `medium`. Give `--model` only when you run a single agent.
- `--keep` leaves the workspaces in `~/.cache/worktrees` for inspection.

A batch of three repeats is over 30 sessions, so start with one case while you edit.

## Change the environment

Edit the real files, then run with `--arm current`. There is no second copy to
keep in sync.

| To change          | Edit                                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------------- |
| Instructions       | `AGENTS.md`, `docs/`, `CONTRIBUTING.md`                                                           |
| Skills             | `.agents/skills/`                                                                                 |
| Repository tools   | `tools/`, `vite.config.ts`, package scripts                                                       |
| Host system prompt | [`environment/system-prompt.md`](./environment/system-prompt.md), added to the agent's own prompt |
| Project settings   | `.claude/settings.json`                                                                           |
| User settings      | [`environment/settings.json`](./environment/settings.json)                                        |
| GitHub behavior    | [`github.mts`](./github.mts)                                                                      |

Skills in `~/.claude/skills` also load, as they do in real work. `tools/agent-evals`
is removed from the copy, so an agent cannot read its own checks.

## Read the result

The score is the weighted share of checks that passed, averaged per case. The last
column counts runs that avoided the original failure. A high score with a low last
column means the agent did the work but repeated the mistake.

Evidence for each run is in `~/.cache/trizum-agent-evals/results/<time>/`:
`transcript.jsonl`, `replies.md`, `calls.json`, `changes.diff` and the GitHub events.
Read the transcript of a failed check before you change any guidance. The check may
be wrong. To score saved results again, run
`node tools/agent-evals/report.mts <results.jsonl>`.

## Add a case

Add a file to [`cases/`](./cases). Use the words the user really typed, and name
the threads in `evidence`. Mark the check that reproduces the original failure with
`key`. Run it against the commit where the failure happened. If it passes
there, the case does not reproduce the failure, so change it or leave it out.

Agents see the branch name and the setup commits. Keep both neutral.

## What is simulated

- `gh` is a stand-in with one pull request in a JSON file. Checks, Mergify and the
  merge move forward each time the agent reads GitHub, not with the clock.
- `vp run check` covers only the changed files. `vp run test` and `vp run build` on
  the whole workspace report success without running. Focused commands and the PWA
  dev server run for real. A run cannot tell you whether the change passes CI.
- Each run has its own local `origin`. A sandbox blocks the real `gh`, SSH, and
  this repository, and no GitHub token is passed in.
- Antigravity has no option for system prompt text, so the host prompt opens its first
  message instead.
- Personal MCP servers and plugins are left out for Claude Code and Codex. Antigravity
  has no such option, so check `agy mcp list` first.
- Codex and Antigravity are not woken when background work ends after their turn, as
  Claude Code is.
