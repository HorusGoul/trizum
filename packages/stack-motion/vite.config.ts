import { defineConfig } from "vite-plus";

export default defineConfig({
  run: {
    tasks: {
      build: {
        command: "NODE_ENV=production tsc -b tsconfig.json --force",
        dependsOn: ["@trizum/router-dev#build"],
        cache: {
          input: ["src/**", "tsconfig.json", "!dist/**", "!**/*.tsbuildinfo"],
          output: ["dist/**"],
        },
      },
      check: {
        command: "vp check .",
        dependsOn: ["@trizum/router-dev#build"],
      },
      // The unit tests, then a model check of the order in which the presenter and the stack
      // act (spec/StackMotion.tla).
      test: {
        command:
          "vp test . && vp exec everystate -config spec/StackMotion.cfg spec/StackMotion.tla",
        dependsOn: ["@trizum/router-dev#build"],
      },
    },
  },
  test: { name: "stack-motion", include: ["src/**/*.test.{ts,tsx}"] },
});
