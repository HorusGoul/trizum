import { defineConfig } from "vite-plus";

export default defineConfig({
  run: {
    tasks: {
      build: {
        command: "NODE_ENV=production tsc -b tsconfig.json --force",
        dependsOn: ["@trizum/router-workspace#build"],
        cache: {
          input: ["src/**", "tsconfig.json", "!dist/**", "!**/*.tsbuildinfo"],
          output: ["dist/**"],
        },
      },
      check: {
        command: "vp check .",
        dependsOn: ["@trizum/router-workspace#build"],
      },
    },
  },
});
