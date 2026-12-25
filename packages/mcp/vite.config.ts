import { defineConfig } from "vite-plus";

export default defineConfig({
  run: {
    tasks: {
      codegen: {
        command: "node ../icon-sprite/dist/cli.js ./iconSprite.config.mjs",
        dependsOn: ["@trizum/ui#build"],
        cache: {
          input: [{ auto: true }, "!src/generated/**", "../ui/src/**", "../ui/icons/**"],
          output: ["src/generated/iconSprite.svg", "src/generated/iconSprite.gen.ts"],
        },
      },
      build: {
        command:
          "tsc -b tsconfig.json --force && vp build --config vite.widget.config.ts && cp src/generated/iconSprite.svg dist/widget.svg",
        dependsOn: ["codegen"],
        cache: {
          input: [
            "src/**",
            "iconSprite.config.mjs",
            "tsconfig.json",
            "package.json",
            "vite.widget.config.ts",
          ],
          output: ["dist/**"],
        },
      },
      check: {
        command: "vp check .",
        dependsOn: ["package:submission"],
      },
      "package:submission": {
        command: "node dist/packageSubmission.js",
        dependsOn: ["build"],
        cache: false,
      },
      test: {
        command: "vp test .",
        dependsOn: ["build"],
      },
    },
  },
  test: {
    include: ["src/**/*.test.ts"],
    name: "mcp",
  },
});
