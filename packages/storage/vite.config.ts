import { defineConfig } from "vite-plus";

export default defineConfig({
  run: {
    tasks: {
      build: {
        command: "NODE_ENV=production tsc -b tsconfig.json --force",
        cache: {
          input: [{ auto: true }, "src/**", "tsconfig.json", "!dist/**", "!**/*.tsbuildinfo"],
          output: ["dist/**"],
        },
      },
      check: {
        command: "vp check .",
      },
      "test:native": {
        command:
          "cargo build --locked --manifest-path rust/Cargo.toml && TRIZUM_STORAGE_NATIVE=1 vp test .",
        cache: false,
      },
      test: {
        command: "vp test .",
      },
    },
  },
  test: {
    include: ["src/**/*.test.ts"],
    name: "storage",
  },
});
