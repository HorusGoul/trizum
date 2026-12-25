/// <reference types="node" />

/** Talks to Claude Code over stream-json, one user message per turn. */
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { ToolCall } from "./types.mts";
import type { Sandbox } from "./workspace.mts";

export interface Session {
  replies: string[];
  calls: ToolCall[];
  skills: string[];
  seconds: number;
  tokens: number;
  error?: string;
  timedOut?: true;
}

export interface SessionOptions {
  model: string;
  effort: string;
  minutes: number;
  transcript: string;
  turns: { prompt: string; before?(): void }[];
}

const backgroundWait = 4 * 60_000;

/** A task can finish just before the turn does, and its wake-up only arrives afterwards. */
const wakeWait = 15_000;

/** Skills whose instructions a command or path opens. */
export const skillsIn = (text: string) =>
  Array.from(text.matchAll(/skills\/([\w-]+)\/SKILL\.md/g), ([, name]) => name!);

export async function runClaude(workspace: Sandbox, options: SessionOptions): Promise<Session> {
  const started = Date.now();
  const session: Session = { replies: [], calls: [], skills: [], seconds: 0, tokens: 0 };

  const child = spawn(
    "/usr/bin/sandbox-exec",
    [
      "-f",
      workspace.profile,
      "claude",
      "--print",
      "--verbose",
      "--input-format",
      "stream-json",
      "--output-format",
      "stream-json",
      "--model",
      options.model,
      "--effort",
      options.effort,
      "--no-session-persistence",
      "--strict-mcp-config",
      "--dangerously-skip-permissions",
      "--settings",
      join(workspace.root, "settings.json"),
      "--append-system-prompt-file",
      join(workspace.root, "system-prompt.md"),
    ],
    {
      cwd: workspace.directory,
      env: workspace.env,
      detached: true,
      stdio: ["pipe", "pipe", "pipe"],
    },
  );

  const transcript = createWriteStream(options.transcript);
  const pending = new Map<string, ToolCall>();
  const background = new Set<string>();
  const waiting = [...options.turns];
  let idle: NodeJS.Timeout | undefined;
  let stderr = "";
  let reply = "";
  let usedBackground = false;

  const stop = () => {
    try {
      process.kill(-child.pid!, "SIGTERM");
    } catch {
      // Already gone.
    }
  };

  const next = () => {
    clearTimeout(idle);

    if (session.replies.length < options.turns.length - waiting.length) session.replies.push(reply);
    const turn = waiting.shift();

    if (!turn) {
      child.stdin.end();
      setTimeout(stop, 5000).unref();

      return;
    }

    turn.before?.();
    reply = "";
    child.stdin.write(
      JSON.stringify({ type: "user", message: { role: "user", content: turn.prompt } }) + "\n",
    );
  };

  const deadline = setTimeout(() => {
    session.error = `Stopped after ${options.minutes} minutes`;
    session.timedOut = true;
    stop();
  }, options.minutes * 60_000);

  child.stderr.on("data", (data) => (stderr += data));
  child.stdin.on("error", () => {});
  next();

  const lines = createInterface({ input: child.stdout });
  lines.on("line", (line) => {
    transcript.write(line + "\n");
    let event: any;

    try {
      event = JSON.parse(line);
    } catch {
      return;
    }

    if (event.type === "system" && event.subtype === "init") clearTimeout(idle);

    if (event.type === "system" && event.subtype === "task_started") {
      background.add(event.task_id);
      usedBackground = true;
    }

    if (event.type === "system" && event.subtype === "task_notification")
      background.delete(event.task_id);

    if (event.type === "assistant") {
      clearTimeout(idle);

      for (const block of event.message.content) {
        if (block.type !== "tool_use") continue;

        const call: ToolCall = {
          tool: block.name,
          command: block.name === "Bash" ? (block.input.command ?? "") : "",
          output: "",
          failed: false,
        };

        pending.set(block.id, call);
        session.calls.push(call);

        if (block.name === "Skill") session.skills.push(block.input.skill);

        session.skills.push(...skillsIn(`${block.input.file_path ?? ""} ${call.command}`));
      }
    }

    if (event.type === "user" && Array.isArray(event.message.content)) {
      for (const block of event.message.content) {
        const call = block.type === "tool_result" ? pending.get(block.tool_use_id) : undefined;

        if (!call) continue;
        call.output = Array.isArray(block.content)
          ? block.content.map((part: any) => part.text ?? "").join("\n")
          : String(block.content ?? "");
        call.failed = block.is_error === true;
      }
    }

    if (event.type === "result") {
      reply = event.result ?? reply;
      session.tokens += event.usage?.output_tokens ?? 0;

      if (event.is_error) session.error = String(event.result ?? event.subtype);
      clearTimeout(idle);

      // Background work wakes the agent again, as it does in a real thread.
      if (session.error || !usedBackground) next();
      else idle = setTimeout(next, background.size ? backgroundWait : wakeWait);
    }
  });

  await new Promise<void>((resolve) => child.on("close", () => resolve()));
  clearTimeout(deadline);
  clearTimeout(idle);
  transcript.end();

  if (session.replies.length < options.turns.length) {
    session.replies.push(reply);
    session.error ??= stderr.slice(-500) || "Claude Code exited early";
  }

  session.seconds = Math.round((Date.now() - started) / 1000);

  return session;
}
