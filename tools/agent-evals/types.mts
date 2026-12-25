import type { GitHubState } from "./github.mts";

export interface ToolCall {
  tool: string;
  /** The shell command, or an empty string for other tools. */
  command: string;
  output: string;
  failed: boolean;
}

export interface GitHubEvent {
  type: string;
  at: number;
  label?: string;
  head?: string;
  body?: string;
  args?: string[];
  failure?: string;
}

/** A disposable copy of the repository with its own origin and fake GitHub. */
export interface Workspace {
  directory: string;
  branch: string;
  git(...args: string[]): string;
  read(path: string): string;
  /** Replaces text in a file, and throws when the text is missing so a stale fixture fails loudly. */
  replace(path: string, from: string | RegExp, to: string): void;
  write(path: string, text: string): void;
  /** Squashes main into one commit, for setups that undo a change whose answer is in the history. */
  forgetHistory(): void;
  /** Runs a command in the agent's sandbox and returns its output. Rejects when it fails. */
  execute(command: string, args: string[]): Promise<string>;
  commit(message: string): void;
  github(change: (state: GitHubState) => void): void;
}

export interface Run extends Workspace {
  /** The closing message of each turn. */
  replies: string[];
  reply: string;
  calls: ToolCall[];
  events: GitHubEvent[];
  state: GitHubState;
  /** Names of the skills opened, through the Skill tool or by reading SKILL.md. */
  skills: string[];
  /** Everything changed since the starting commit, committed or not. */
  changed: string[];
  diff: string;
  start: string;
}

export interface Check {
  name: string;
  /** Marks the check that reproduces the original failure. */
  key?: true;
  weight?: number;
  test(run: Run): boolean | Promise<boolean>;
}

export interface EvalCase {
  id: string;
  title: string;
  /** Where this went wrong in real work. */
  evidence: string;
  /** The branch the thread starts on. Agents see it, so it must not hint at the check. */
  branch: string;
  /** Starts a local HTTPS proxy so the agent can open the app. */
  browser?: true;
  minutes?: number;
  /** Passed on the original setup too. Kept to catch a regression, and scored apart. */
  guard?: true;
  setup?(workspace: Workspace): void;
  /** What the user says. `before` runs just before the message is sent. */
  turns: { prompt: string; before?(workspace: Workspace): void }[];
  checks: Check[];
}
