/// <reference types="node" />

// Let Portless choose both the URL and the backend port. Playwright exports the
// named capture only after this child has started its own Vite listener.
export function previewServer(target: "candidate" | "reference") {
  const reference = target === "reference";
  const name = reference ? "trizum-reference" : "trizum-test";
  const directory = reference ? 'cd "$PLAYWRIGHT_REFERENCE_DIR/packages/pwa" && ' : "";
  const command = `portless run --name ${name} sh -c '${directory}echo "Preview: $PORTLESS_URL" && exec vp preview --host 127.0.0.1 --port "$PORT" --strictPort --outDir dist/client'`;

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
