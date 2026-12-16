import { defineConfig } from "vite-plus";

export default defineConfig({
  run: {
    tasks: {
      build: {
        command: "NODE_ENV=production tsc -b tsconfig.json --force",
        cache: {
          output: ["dist/**"],
        },
      },
      check: {
        command: "vp check .",
      },
      test: {
        command: "vp test run",
      },
    },
  },
  test: {
    include: ["src/**/*.test.ts"],
    name: "validation-coordinator",
  },
});
