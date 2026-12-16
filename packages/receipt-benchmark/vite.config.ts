import { defineConfig } from "vite-plus";

export default defineConfig({
  build: { ssr: "src/cli.ts", target: "node26" },
  ssr: { noExternal: [/^@automerge\//, /^dinero\.js/] },
  run: {
    tasks: {
      build: { command: "vp build", cache: false },
      check: { command: "vp check .", dependsOn: ["@trizum/logging#build"] },
      test: { command: "vp test .", cache: false },
    },
  },
  test: { include: ["src/**/*.test.ts"], name: "receipt-benchmark" },
});
