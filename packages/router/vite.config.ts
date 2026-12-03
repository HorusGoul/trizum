import { defineConfig } from "vite-plus";

// The router fork keeps upstream's layout: four packages under ./packages, built and tested
// from here. Tests run through vitest.config.ts, not this file.
export default defineConfig({
  run: {
    tasks: {
      // One task for all four, in dependency order, so dependents wait on a single name.
      build: {
        command: "node scripts/build-packages.ts",
        cache: {
          input: [
            "packages/*/src/**",
            "packages/*/package.json",
            "packages/*/tsconfig.build.json",
            "scripts/build-packages.ts",
            "tsconfig.build.json",
          ],
          output: ["packages/*/dist/**"],
        },
      },
      test: {
        command: "vp exec vitest run --config vitest.config.ts",
      },
    },
  },
});
