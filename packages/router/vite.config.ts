import { defineConfig } from "vite-plus";

// The router fork keeps upstream's layout: four packages under ./packages, tested from here. Each
// package builds itself through scripts/build-packages.ts. Tests run through vitest.config.ts, not this file.
export default defineConfig({
  run: {
    tasks: {
      test: {
        command: "vp exec vitest run --config vitest.config.ts",
      },
    },
  },
});
