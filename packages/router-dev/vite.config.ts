import { defineConfig } from "vite-plus";

// Builds and tests the four router packages, which are siblings of this one. Tests run through
// vitest.config.ts, not this file.
export default defineConfig({
  run: {
    tasks: {
      // One task for all four, in dependency order, so dependents wait on a single name.
      build: {
        command: "node scripts/build-packages.ts",
        cache: {
          input: [
            "../router/src/**",
            "../router-core/src/**",
            "../router-history/src/**",
            "../router-plugin/src/**",
            "../router*/package.json",
            "../router*/tsconfig.build.json",
            "scripts/build-packages.ts",
            "tsconfig.build.json",
          ],
          output: [
            "../router/dist/**",
            "../router-core/dist/**",
            "../router-history/dist/**",
            "../router-plugin/dist/**",
          ],
        },
      },
      test: {
        command: "vp exec vitest run --config vitest.config.ts",
      },
    },
  },
});
