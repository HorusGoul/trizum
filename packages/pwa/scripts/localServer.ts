/// <reference types="node" />

import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

// The script lives in the checkout, so URL discovery works from any directory.
// Disjoint bands separate services. A hash collision must fail at bind time.
const checkout = fileURLToPath(new URL("../../../", import.meta.url));

const services = {
  dev: { start: 15173, ci: 5173, override: "PORT" },
  preview: { start: 21173, ci: 4173, override: "PORT" },
  playwright: { start: 25173, ci: 4173, override: "PLAYWRIGHT_PORT" },
  "visual-reference": { start: 29173, ci: 4174, override: undefined },
  review: { start: 34310, ci: 4310, override: "VISUAL_REVIEW_PORT" },
};

type Service = keyof typeof services;

export const host = "127.0.0.1";

function parsePort(value: string) {
  const port = Number(value);

  if (!/^\d+$/.test(value) || port < 1 || port > 65535)
    throw new Error(`Invalid port "${value}". Expected an integer from 1 to 65535.`);

  return port;
}

export function serverURL(service: Service, env: NodeJS.ProcessEnv = process.env, root = checkout) {
  const external =
    service === "playwright"
      ? env.PLAYWRIGHT_BASE_URL
      : service === "visual-reference"
        ? env.PLAYWRIGHT_REFERENCE_URL
        : undefined;

  if (external) {
    const url = new URL(external);

    if (!["http:", "https:"].includes(url.protocol) || url.port === "0")
      throw new Error("Provide an HTTP or HTTPS server URL.");

    return external;
  }

  const { start, ci, override } = services[service];
  const value = override && env[override];
  const hash = createHash("sha256").update(root).digest().readUInt32BE();

  const port = value
    ? parsePort(value)
    : env.CI && env.CI !== "false" && env.CI !== "0"
      ? ci
      : start + (hash % 4000);

  return `http://${host}:${port}`;
}

// Normalize explicit ports once so Vite never receives conflicting flags.
export function serverArgs(
  service: "dev" | "preview" | "review",
  args: string[],
  env = process.env,
) {
  const forwarded: string[] = [];
  let port: number | undefined;

  for (let i = args[0] === "--" ? 1 : 0; i < args.length; i++) {
    const arg = args[i];

    if (arg === "--port" || arg === "-p") port = parsePort(args[++i] ?? "");
    else if (/^(--port|-p)=/.test(arg)) port = parsePort(arg.slice(arg.indexOf("=") + 1));
    else if (arg === "--strictPort" || arg === "--strict-port") continue;
    else if (/^--(no-)?strict-?[Pp]ort/.test(arg) || arg === "--")
      throw new Error("Local servers require strict port binding.");
    else forwarded.push(arg);
  }

  port ??= Number(new URL(serverURL(service, env)).port || 80);

  if (!forwarded.some((arg) => arg === "--host" || arg.startsWith("--host=")))
    forwarded.push("--host", host);

  return { port, args: [...forwarded, "--port", String(port), "--strictPort"] };
}

if (import.meta.main) {
  const [command, kind] = process.argv.slice(2);
  const service = Object.keys(services).find((key): key is Service => key === kind);

  if (command !== "url" || !service)
    throw new Error(`Usage: node scripts/localServer.ts url <${Object.keys(services).join("|")}>`);

  process.stdout.write(serverURL(service) + "\n");
}
