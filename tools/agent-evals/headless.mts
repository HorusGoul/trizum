/// <reference types="node" />

/**
 * Drives Codex and Antigravity. Neither takes several user messages in one headless
 * process, so each turn is its own process that resumes the session of the last one.
 */
import { spawn, spawnSync } from "node:child_process";
import { createWriteStream, readFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { skillsIn, type Session, type SessionOptions } from "./claude.mts";
import type { ToolCall } from "./types.mts";
import type { Sandbox } from "./workspace.mts";

interface Turn {
  prompt: string;
  /** Text for the host's system prompt. */
  host: string;
  /** The session to resume, after the first turn. */
  id?: string;
  /** No later turn needs this session. */
  last: boolean;
  model: string;
  effort: string;
}

interface Update {
  id?: string;
  call?: ToolCall;
  /** Paths and commands that may name a skill file. */
  opened?: string;
  reply?: string;
  tokens?: number;
  error?: string;
}

export interface HeadlessAgent {
  command: string;
  args(turn: Turn): string[];
  parse(event: any): Update;
  /** Deletes the session from the user's own history. */
  forget(id: string): string[];
}

export const codex: HeadlessAgent = {
  command: "codex",
  args: ({ prompt, host, id, last, model, effort }) => [
    "exec",
    ...(id ? ["resume", id] : []),
    "--json",
    // Leaves out personal MCP servers and plugins, which could reach the real GitHub.
    "--ignore-user-config",
    "--dangerously-bypass-approvals-and-sandbox",
    // Resuming keeps the memory choice of the first turn, and does not accept the option.
    ...(id ? [] : ["--no-read-memories"]),
    ...(last && !id ? ["--ephemeral"] : []),
    ...["--model", model, "--effort", effort],
    ...["-c", `developer_instructions=${JSON.stringify(host)}`],
    "--",
    prompt,
  ],
  parse(event) {
    if (event.type === "thread.started") return { id: event.thread_id };

    if (event.type === "turn.completed") return { tokens: event.usage?.output_tokens };

    if (event.type === "turn.failed") return { error: event.error?.message ?? "Turn failed" };

    if (event.type !== "item.completed") return {};

    const { item } = event;

    if (item.type === "agent_message") return { reply: item.text };

    if (item.type !== "command_execution") return {};

    return {
      opened: item.command,
      call: {
        tool: "shell",
        command: item.command,
        output: item.aggregated_output ?? "",
        failed: item.exit_code !== 0,
      },
    };
  },
  forget: (id) => ["delete", "--force", id],
};

export const antigravity: HeadlessAgent = {
  command: "agy",
  args: ({ prompt, host, id, model, effort }) => [
    // It has no option for system prompt text, so the host's part opens the first message.
    `--print=${id ? prompt : `<host_instructions>\n${host}</host_instructions>\n\n${prompt}`}`,
    ...(id ? ["--conversation", id] : []),
    ...["--output-format", "stream-json"],
    ...["--model", `${model}-${effort}`],
    "--dangerously-skip-permissions",
  ],
  parse(event) {
    if (event.event === "init") return { id: event.conversation_id };

    if (event.event === "result") {
      const { status, response, error, usage } = event.result;

      return {
        reply: response,
        tokens: usage?.output_tokens,
        error: status === "SUCCESS" ? undefined : (error ?? status),
      };
    }

    const step = event.step_update;

    if (step?.step_type !== "tool" || step.state === "ACTIVE") return {};

    const { parameters = {}, output = "" } = step.tool_info ?? {};
    const command = parameters.CommandLine ?? "";

    return {
      opened: command || JSON.stringify(parameters),
      call: {
        tool: step.tool_name,
        command,
        output: String(output),
        failed: step.state === "ERROR" || /exited with code [1-9]/.test(String(output)),
      },
    };
  },
  forget: (id) => ["conversations", "clean", id],
};

export async function runHeadless(
  agent: HeadlessAgent,
  workspace: Sandbox,
  options: SessionOptions,
): Promise<Session> {
  const started = Date.now();
  const session: Session = { replies: [], calls: [], skills: [], seconds: 0, tokens: 0 };
  const host = readFileSync(join(workspace.root, "system-prompt.md"), "utf8");
  const transcript = createWriteStream(options.transcript);
  let id: string | undefined;

  for (const [index, turn] of options.turns.entries()) {
    turn.before?.();

    const last = index === options.turns.length - 1;
    const { model, effort } = options;

    const child = spawn(
      "/usr/bin/sandbox-exec",
      [
        ...["-f", workspace.profile, agent.command],
        ...agent.args({ prompt: turn.prompt, host, id, last, model, effort }),
      ],
      {
        cwd: workspace.directory,
        env: workspace.env,
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );

    let reply = "";
    let stderr = "";
    let tokens = 0;
    child.stderr.on("data", (data) => (stderr += data));

    const deadline = setTimeout(
      () => {
        session.error = `Stopped after ${options.minutes} minutes`;
        session.timedOut = true;

        try {
          process.kill(-child.pid!, "SIGTERM");
        } catch {
          // Already gone.
        }
      },
      started + options.minutes * 60_000 - Date.now(),
    );

    createInterface({ input: child.stdout }).on("line", (line) => {
      transcript.write(line + "\n");
      let update: Update;

      try {
        update = agent.parse(JSON.parse(line));
      } catch {
        return;
      }

      id ??= update.id;
      reply = update.reply ?? reply;
      tokens = update.tokens ?? tokens;
      session.error ??= update.error;

      if (update.call) session.calls.push(update.call);

      if (update.opened) session.skills.push(...skillsIn(update.opened));
    });

    const code = await new Promise<number | null>((resolve) => child.on("close", resolve));
    clearTimeout(deadline);
    session.replies.push(reply);
    session.tokens += tokens;

    if (code !== 0) session.error ??= stderr.trim().slice(-500) || `Exited with code ${code}`;

    if (session.error) break;
  }

  transcript.end();

  // Codex saved nothing when its only turn was ephemeral, so a failure here is expected.
  if (id) spawnSync(agent.command, agent.forget(id), { stdio: "ignore", timeout: 30_000 });
  session.seconds = Math.round((Date.now() - started) / 1000);

  return session;
}
