/// <reference types="node" />

import type { Plugin } from "vite-plus";

export function portlessServer(env = process.env): Plugin {
  return {
    name: "trizum-portless-server",
    apply: "serve",
    config(config, { isPreview }) {
      if (!env.PORTLESS_URL) return;

      const key = isPreview ? "preview" : "server";
      const port = Number(env.PORT);
      const requested = config[key]?.port;

      // Vite merges CLI flags before this hook. Portless may itself supply
      // --port, but a different listener would leave the route pointing elsewhere.
      if (requested !== undefined && requested !== port)
        throw new Error(
          "Use PORTLESS_APP_PORT instead of --port to set the Portless backend port.",
        );

      return { [key]: { port, strictPort: true, host: config[key]?.host ?? "127.0.0.1" } };
    },
  };
}

// Let Portless choose both the URL and the backend port. Playwright exports the
// named capture only after this child has started its own Vite listener.
export function previewServer(target: "candidate" | "reference") {
  const reference = target === "reference";
  const name = reference ? "trizum-reference" : "trizum-test";
  const directory = reference ? 'cd "$PLAYWRIGHT_REFERENCE_DIR/packages/pwa" && ' : "";
  const command = `portless run --name ${name} sh -c '${directory}echo "Preview: $PORTLESS_URL" && exec ./node_modules/.bin/vp preview --host 127.0.0.1 --port "$PORT" --strictPort --outDir dist/client'`;

  return {
    command,
    wait: {
      stdout: reference
        ? /Preview: (?<PLAYWRIGHT_REFERENCE_URL>https?:\/\/\S+)\s[\s\S]*Local:\s+http:\/\/127\.0\.0\.1:/
        : /Preview: (?<PLAYWRIGHT_TEST_BASE_URL>https?:\/\/\S+)\s[\s\S]*Local:\s+http:\/\/127\.0\.0\.1:/,
    },
    reuseExistingServer: false,
    gracefulShutdown: { signal: "SIGTERM" as const, timeout: 5000 },
  };
}

export function externalURL(value?: string) {
  if (!value) return undefined;
  const url = new URL(value);

  if (url.protocol !== "http:" && url.protocol !== "https:")
    throw new Error("Provide an HTTP or HTTPS server URL.");

  return value;
}
