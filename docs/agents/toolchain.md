# Toolchain setup

Read this when setting up the workspace, updating dependencies, or diagnosing
runtime and package-manager problems.

## Sources of truth

- [`.node-version`](../../.node-version): Node version.
- [`mise.toml`](../../mise.toml): native-tooling Ruby version.
- [`package.json`](../../package.json): pnpm version and workspace scripts.
- [`vite.config.ts`](../../vite.config.ts): Vite+ configuration and workspace tasks.
- [Storage build targets](../../packages/storage/README.md#building-and-testing) for native Rust and WebAssembly.
- Each package's `package.json` and `vite.config.ts`: package commands.

Development and CI use the Node.js 26 release in `.node-version`. The server
Docker build verifies the official Node binaries for that pin and
copies the same executable into production. Update both architecture checksums
in `packages/server/Dockerfile` from the release’s `SHASUMS256.txt` when changing
the pin. Keep the root `engines.node` and Node type catalog aligned.
Native TypeScript scripts use Node's type stripping and must use erasable
syntax. Node 26 removed `--experimental-transform-types`.

Use pnpm through Vite+ (`vp`). Workspace commands are listed in the
[root guide](../../AGENTS.md); use `vp run <task-or-script>` so workspace tasks
and package scripts run their prerequisites. The workspace root rejects direct
`vp dev` and `vp build` commands.

Run `vp run dev` or `vp run preview` at the workspace root. The PWA uses
[Portless](https://portless.sh/) to assign a backend port and print the local URL.
Linked worktrees get a prefix derived from the full branch name. From
`packages/pwa`, use `vp exec portless list` to see active routes. For a
running server, `vp exec portless get trizum` prints the dev URL. Use
`trizum-preview` for preview and `trizum-review` for the gallery.
To choose a backend port, use `PORTLESS_APP_PORT=4201 vp run dev` or
`PORTLESS_APP_PORT=4202 vp run preview`. A conflicting Vite `--port`
would break the advertised route and fails at startup.

From `packages/pwa`, run `vp exec portless proxy start` once before the first
local browser test. The default HTTPS setup may request permission to trust
its local certificate authority. To use HTTP without changing the trust store
or hosts file on a machine that resolves `*.localhost`, run
`vp exec portless proxy start --unprivileged` instead.
See the [E2E guide](../../packages/pwa/e2e/README.md) for browser tests.

Local root checks, tests and builds share a [validation queue](../../packages/validation-coordinator/README.md)
with PWA validation tasks. Run `vp run validation:status` to see the running
and waiting processes across linked worktrees. A focused PWA unit test uses
`vp run --filter @trizum/pwa test api/auth-origins.test.ts`.

The root `prepare` script uses `vp config --no-agent` to install hooks without
rewriting `AGENTS.md`. Keep that flag so installs preserve the minimal guide.

## T3 Code worktrees

See [`t3.json`](../../t3.json) for worktree actions and
[`scripts/setup-worktree.sh`](../../scripts/setup-worktree.sh) for setup.

## Troubleshooting

If setup, runtime, or package-manager behavior looks wrong, run `vp env doctor`
and include its output when asking for help.

Use `vp help` or `vp <command> --help` for CLI usage. Vite+ documentation is
available in `node_modules/vite-plus/docs` after installation.
