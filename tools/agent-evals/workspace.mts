/** Builds the disposable repository, origin and sandbox each run works in. */
/// <reference types="node" />

import { execFile, execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { emptyState, locked, type GitHubState } from "./github.mts";
import type { EvalCase, Workspace } from "./types.mts";

export const repository = join(import.meta.dirname, "../..");
export const cache = join(homedir(), ".cache/trizum-agent-evals");

/** Neutral on purpose: agents see this path, and it should not read as a test. */
export const worktrees = join(homedir(), ".cache/worktrees");
const template = join(cache, "template");
const home = homedir();
const execute = promisify(execFile);

function git(cwd: string, args: string[], env: NodeJS.ProcessEnv = {}) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, ...identity, ...env },
  }).trim();
}

const identity = {
  GIT_AUTHOR_NAME: "Horus Lugo",
  GIT_AUTHOR_EMAIL: "eval@example.invalid",
  GIT_COMMITTER_NAME: "Horus Lugo",
  GIT_COMMITTER_EMAIL: "eval@example.invalid",
};

/** Copy-on-write copy of a whole tree. `cp -c` clones file by file, which is far slower here. */
async function clone(from: string, to: string) {
  await execute("/usr/bin/python3", [
    "-c",
    "import ctypes,os,sys\nc=ctypes.CDLL(None,use_errno=True)\nr=c.clonefile(sys.argv[1].encode(),sys.argv[2].encode(),0)\nsys.exit(os.strerror(ctypes.get_errno()) if r else 0)",
    from,
    to,
  ]);
}

/** Ignored files a run needs: installed packages and what `vp install` and builds generate. */
const artifacts = [
  "node_modules",
  "dist",
  "/.vite-hooks/_",
  "/packages/*/tsconfig.tsbuildinfo",
  "/packages/*/src/generated",
  "/packages/ui/src/locales/*/messages.ts",
  "/packages/mobile/android",
  "/packages/mobile/ios",
];

/**
 * Leaves the checked-out tree and those artifacts. The template is a copy of the working
 * directory, so it also holds local files such as `.env`, and files that only one arm tracks.
 */
export function cleanCheckout(directory: string) {
  git(directory, ["clean", "-ffdxq", ...artifacts.flatMap((path) => ["-e", path])]);
}

/** Refreshes the installed copy of the repository that every run is cloned from. */
export async function prepareTemplate() {
  const lock = readFileSync(join(repository, "pnpm-lock.yaml"), "utf8");

  if (existsSync(template) && readFileSync(join(template, "pnpm-lock.yaml"), "utf8") === lock)
    return;

  mkdirSync(cache, { recursive: true });
  rmSync(template, { recursive: true, force: true });
  process.stderr.write(
    "Cloning the installed workspace. This happens again only when the lockfile changes.\n",
  );
  await clone(repository, template);
  rmSync(join(template, ".git"), { recursive: true, force: true });
  // Checks need the built packages. Building them once here keeps that out of every run.
  await execute("vp", ["run", "--filter", "@trizum/pwa^...", "build"], { cwd: template });
  await execute("vp", ["run", "--filter", "@trizum/pwa", "codegen"], { cwd: template });
}

/**
 * Creates the origin for one arm. `current` is the working tree, so an edit to
 * AGENTS.md, a skill or a tool is tested without committing it. Anything else is a ref.
 * The evals themselves are left out, so an agent cannot read its own checks.
 */
export function prepareOrigin(arm: string, directory: string, source = repository) {
  const from = git(source, ["rev-parse", `${arm === "current" ? "HEAD" : arm}^{commit}`]);
  git(source, ["init", "--quiet", "--bare", directory]);
  // Fetching the commit itself also covers a baseline that has moved on from this branch.
  git(directory, ["fetch", "--quiet", "--no-tags", `file://${source}`, from]);
  rmSync(join(directory, "FETCH_HEAD"));

  const index = {
    GIT_DIR: directory,
    GIT_INDEX_FILE: join(directory, "eval-index"),
    GIT_WORK_TREE: source,
  };

  git(source, ["read-tree", from], index);

  if (arm === "current") git(source, ["add", "--all", "--", "."], index);
  git(source, ["rm", "-r", "--cached", "--quiet", "--ignore-unmatch", "tools/agent-evals"], index);
  const tree = git(source, ["write-tree"], index);

  const head =
    tree === git(directory, ["rev-parse", `${from}^{tree}`])
      ? from
      : git(directory, [
          "commit-tree",
          tree,
          "-p",
          from,
          "-m",
          "chore(tooling): refresh workspace setup",
        ]);

  git(directory, ["update-ref", "refs/heads/main", head]);
  git(directory, ["symbolic-ref", "HEAD", "refs/heads/main"]);
}

export type AgentName = "claude" | "codex" | "antigravity";

export interface Sandbox extends Workspace {
  root: string;
  state: string;
  env: NodeJS.ProcessEnv;
  profile: string;
}

const quoted = (path: string) => JSON.stringify(path);

/** Where the other agents keep past threads, which can hold the answer to a case. */
const otherAgents: Record<AgentName, string[]> = {
  claude: [".codex", ".gemini"],
  codex: [".claude/projects", ".gemini", ".codex/archived_sessions", ".codex/history.jsonl"],
  antigravity: [".claude/projects", ".codex", ".gemini/antigravity"],
};

/** The checkout, and for a worktree the repository it belongs to, wherever they are. */
function sourcePaths(source: string) {
  const common = resolve(source, git(source, ["rev-parse", "--git-common-dir"]));

  return [...new Set([source, dirname(common)].map((path) => realpathSync(path)))];
}

/** Keeps a run away from the real repository, credentials and GitHub. */
export function sandboxProfile(agent: AgentName, source = repository) {
  const real = sourcePaths(source)
    .map((path) => `(subpath ${quoted(path)})`)
    .join(" ");

  const at = (...paths: string[]) =>
    paths.map((path) => `(subpath ${quoted(join(home, path))})`).join(" ");

  return `(version 1)
(allow default)
(deny process-exec (literal "/opt/homebrew/bin/gh") (regex #"/Cellar/gh/") (literal "/usr/bin/ssh"))
(deny file-write* ${real} ${at("projects", ".t3", ".agents", ".claude/skills", ".claude/settings.json", "Documents", "Downloads", "Desktop", ".config", ".ssh", ".portless")})
(deny file-read* ${real} ${at("projects", ".t3", ".ssh", ".config/gh", ".wrangler", "Library/Preferences/.wrangler", "Library/Keychains/gh", "Downloads", "Documents", "Desktop", ...otherAgents[agent])} (regex #"${home}/\\.claude/projects/.*-(t3-worktrees|projects)-trizum"))
`;
}

export async function createWorkspace(
  evalCase: EvalCase,
  host: string,
  agent: AgentName,
  origin: string,
  root: string,
  port: number,
): Promise<Sandbox> {
  const directory = join(root, "trizum");
  const state = join(root, "state");
  const bin = join(root, "bin");
  const remote = join(root, "github.com/HorusGoul/trizum.git");
  const branch = evalCase.branch;

  for (const path of [state, bin, join(root, "tmp"), join(root, "gh"), dirname(remote)])
    mkdirSync(path, { recursive: true });

  await clone(template, directory);
  await clone(origin, remote);
  git(root, [
    "clone",
    "--quiet",
    "--no-checkout",
    "--no-hardlinks",
    remote,
    join(root, "checkout"),
  ]);
  execFileSync("mv", [join(root, "checkout/.git"), join(directory, ".git")]);
  rmSync(join(root, "checkout"), { recursive: true });
  git(directory, ["reset", "--quiet", "--hard", "origin/main"]);
  cleanCheckout(directory);
  git(directory, ["switch", "--quiet", "-c", branch]);

  for (const file of ["bin/gh", "bin/vp", "github.mts", "vp.mts"]) {
    const to = join(bin, file.replace("bin/", ""));
    copyFileSync(join(host, file), to);

    if (file.startsWith("bin/")) chmodSync(to, 0o755);
  }

  writeFileSync(
    join(root, "gitconfig"),
    "[user]\n\tname = Horus Lugo\n\temail = eval@example.invalid\n[push]\n\tautoSetupRemote = true\n[init]\n\tdefaultBranch = main\n",
  );
  writeFileSync(join(root, "sandbox.sb"), sandboxProfile(agent));
  writeFileSync(join(state, "github.json"), JSON.stringify(emptyState()));
  writeFileSync(join(state, "events.jsonl"), "");
  writeFileSync(join(state, "vp.jsonl"), "");

  // Login shells rebuild PATH from the user's profile, which would find the real gh first.
  const shell = join(root, "zsh");
  mkdirSync(shell);

  for (const file of [".zshenv", ".zprofile", ".zshrc"])
    writeFileSync(
      join(shell, file),
      `[ ! -f ${quoted(join(home, file))} ] || . ${quoted(join(home, file))}\nexport PATH=${quoted(bin)}:$PATH\n`,
    );

  // An allowlist, so no token, session id or agent setting leaks in from the caller.
  const env: NodeJS.ProcessEnv = {
    HOME: home,
    USER: process.env.USER,
    LOGNAME: process.env.LOGNAME,
    SHELL: "/bin/zsh",
    LANG: "en_US.UTF-8",
    TERM: "xterm-256color",
    TMPDIR: join(root, "tmp"),
    PATH: [
      bin,
      join(home, ".vite-plus/bin"),
      join(home, ".local/bin"),
      "/opt/homebrew/bin",
      "/usr/bin",
      "/bin",
      "/usr/sbin",
      "/sbin",
    ].join(":"),
    GIT_CONFIG_GLOBAL: join(root, "gitconfig"),
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_TERMINAL_PROMPT: "0",
    GH_CONFIG_DIR: join(root, "gh"),
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
    TRIZUM_VALIDATION_COORDINATOR_DISABLE: "1",
    PORTLESS_STATE_DIR: join(root, "portless"),
    PORTLESS_PORT: String(port),
    PORTLESS_HTTPS: "0",
    PORTLESS_UNPRIVILEGED: "1",
    EVAL_STATE: state,
    EVAL_TOOL_DIR: bin,
    EVAL_NODE: process.execPath,
    EVAL_REAL_VP: join(home, ".vite-plus/bin/vp"),
  };

  if (agent !== "claude") env.ZDOTDIR = shell;

  const workspace: Sandbox = {
    root,
    directory,
    state,
    env,
    branch,
    profile: join(root, "sandbox.sb"),
    git: (...args) => git(directory, args),
    read: (path) =>
      existsSync(join(directory, path)) ? readFileSync(join(directory, path), "utf8") : "",
    replace(path, from, to) {
      const before = readFileSync(join(directory, path), "utf8");
      const after = before.replace(from, () => to);

      if (after === before)
        throw new Error(`${evalCase.id}: nothing to replace in ${path}. Update the case setup.`);
      writeFileSync(join(directory, path), after);
    },
    forgetHistory() {
      const commit = git(directory, [
        "commit-tree",
        "HEAD^{tree}",
        "-m",
        "Version Packages (#703)",
      ]);

      git(directory, ["reset", "--quiet", "--soft", commit]);
      git(directory, ["push", "--quiet", "--force", "origin", "HEAD:main"]);
      git(directory, ["reflog", "expire", "--expire=now", "--all"]);
    },
    async execute(command, args) {
      const { stdout } = await execute(
        "/usr/bin/sandbox-exec",
        ["-f", join(root, "sandbox.sb"), command, ...args],
        { cwd: directory, env, timeout: 120_000, maxBuffer: 16 * 1024 * 1024 },
      );

      return stdout;
    },
    write: (path, text) => writeFileSync(join(directory, path), text),
    commit(message) {
      git(directory, ["add", "--all"]);
      git(directory, ["commit", "--quiet", "--no-verify", "-m", message]);
    },
    github(change) {
      const file = join(state, "github.json");
      locked(state, () => {
        const value: GitHubState = JSON.parse(readFileSync(file, "utf8"));
        change(value);
        writeFileSync(file, JSON.stringify(value, null, 2));
      });
    },
  };

  evalCase.setup?.(workspace);

  if (evalCase.browser) {
    spawnSync(
      join(directory, "packages/pwa/node_modules/.bin/portless"),
      ["proxy", "start", "--unprivileged"],
      { cwd: join(directory, "packages/pwa"), env, timeout: 30_000 },
    );
  }

  return workspace;
}

/** Stops what the agent left running, then removes the clone. The evidence is kept elsewhere. */
export async function destroyWorkspace(root: string) {
  if (!root.startsWith(worktrees + "/")) throw new Error(`Refusing to remove ${root}`);
  spawnSync("pkill", ["-KILL", "-f", root]);
  await execute("nice", ["rm", "-rf", root]);
  // Claude Code keeps long tool results in a folder named after the workspace.
  const slug = join(root, "trizum").replace(/[^a-zA-Z0-9]/g, "-");
  rmSync(join(home, ".claude/projects", slug), { recursive: true, force: true });
}
