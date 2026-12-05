import { resolve } from "node:path";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import {
  ssrFlagForNodeTestsPlugin,
  tanstackAliases,
  tanstackSubpathPlugin,
} from "./vitest.aliases.ts";

const here = import.meta.dirname;

// The tests live in the four router packages, which are siblings of this one. Rooting the run
// at packages/ lets the globs reach them.
export default defineConfig({
  root: resolve(here, ".."),
  cacheDir: resolve(here, "node_modules/.vite"),
  plugins: [ssrFlagForNodeTestsPlugin(), tanstackSubpathPlugin(), react()],
  resolve: {
    alias: tanstackAliases,
  },
  test: {
    environment: "jsdom",
    setupFiles: [resolve(here, "tests/setup-tests.ts")],
    include: [
      "router-history/tests/**/*.{test,spec}.{ts,tsx}",
      "router-core/tests/**/*.{test,spec}.{ts,tsx}",
      "router/tests/**/*.{test,spec}.{ts,tsx}",
      "router-plugin/tests/**/*.{test,spec}.{ts,tsx}",
    ],
    exclude: ["**/node_modules/**"],
  },
});
