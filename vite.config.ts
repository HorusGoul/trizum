import { execFileSync } from "node:child_process";
import { defineConfig, type UserConfig } from "vite-plus";
import reactDoctorConfig, { reactDoctorSettings } from "./doctor.config.ts";

const rootAppCommandMessage = [
  "The workspace root is not an app package.",
  "",
  "Run repo scripts from the workspace root:",
  "  vp run dev",
  "  vp run build",
  "",
  "Or run package scripts from the package directory:",
  "  cd packages/pwa && vp run dev",
  "  cd packages/pwa && vp run build",
].join("\n");

// Vite+ workspace checks read lint/fmt settings from the root config. Keep
// package-relative and workspace-relative generated paths here so root checks
// and package-local `vp check .` commands skip the same generated outputs.
const ignorePatterns = [
  ".agent/**",
  ".visual-reference/**",
  ".agents/**",
  ".claude/**",
  ".codex/**",
  ".continue/**",
  ".cursor/**",
  ".gemini/**",
  ".opencode/**",
  ".pi/**",
  ".roo/**",
  ".windsurf/**",
  ".vite-hooks/**",
  "tools/oxlint/anti-slop/**",
  // The router fork (five packages) keeps upstream's formatting and lint rules, so it stays
  // comparable with upstream. The stack of screens is trizum's own code and follows ours.
  "packages/router/*",
  "!packages/router/src",
  "packages/router/src/*",
  "!packages/router/src/stack",
  "!packages/router/tests",
  "packages/router/tests/*",
  "!packages/router/tests/stack",
  "packages/router-core/**",
  "packages/router-dev/**",
  "packages/router-history/**",
  "packages/router-plugin/**",
  "**/dist/**",
  "**/storybook-static/**",
  "**/visual-results/**",
  "**/visual-report/**",
  "**/visual-review/**",
  "packages/ui/src/generated/**",
  "packages/mcp/src/generated/**",
  "**/locales/*/messages.ts",
  "**/node_modules/**",
  "**/coverage/**",
  "**/.tanstack/**",
  "**/.wrangler/**",
  "android/**",
  "ios/**",
  "api/types.d.ts",
  "src/generated/**",
  "src/routeTree.gen.ts",
  "drizzle/meta/**",
  "packages/mobile/android/**",
  "packages/mobile/ios/**",
  "packages/pwa/api/types.d.ts",
  "packages/pwa/src/generated/**",
  "packages/pwa/src/routeTree.gen.ts",
  "packages/server/build/**",
  "packages/server/drizzle/meta/**",
];

function rootAppCommandGuard() {
  return {
    config() {
      if (process.env.VP_COMMAND !== "dev" && process.env.VP_COMMAND !== "build") {
        return;
      }

      const error = new Error(rootAppCommandMessage);
      error.stack = rootAppCommandMessage;
      throw error;
    },
    enforce: "pre",
    name: "trizum-root-app-command-guard",
  } satisfies NonNullable<UserConfig["plugins"]>[number];
}

function stagedCatalogTasks() {
  if (process.env.TRIZUM_PRE_COMMIT !== "1") {
    return ["vp run lingui:extract"];
  }

  // Include both sides of moves out of a source tree. lint-staged only
  // passes the destination and omits deleted files from its argument list.
  const inputs = execFileSync("git", [
    "diff",
    "--cached",
    "--name-only",
    "--no-renames",
    "-z",
    "--",
    "packages/pwa/src",
    "packages/pwa/locale",
    "packages/pwa/lingui.config.ts",
    "packages/pwa/package.json",
    "packages/ui/src",
    "packages/ui/lingui.config.ts",
    "packages/ui/package.json",
    "package.json",
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
  ]);

  return inputs.length ? ["vp run lingui:extract"] : [];
}

const toolingConfig = {
  fmt: {
    ignorePatterns,
    sortPackageJson: true,
    sortTailwindcss: true,
  },
  lint: {
    categories: {
      correctness: "error",
    },
    env: {
      browser: true,
      es2024: true,
      node: true,
    },
    ignorePatterns,
    jsPlugins: [
      {
        name: "anti-slop",
        specifier: "./tools/oxlint/anti-slop/index.ts",
      },
      {
        name: "trizum-design",
        specifier: "./tools/oxlint/design/index.ts",
      },
      {
        name: "trizum-e2e",
        specifier: "./tools/oxlint/e2e/index.ts",
      },
      {
        name: "vite-plus",
        specifier: "vite-plus/oxlint-plugin",
      },
      {
        name: "lingui",
        specifier: "eslint-plugin-lingui",
      },
      {
        name: "react-doctor",
        specifier: "oxlint-plugin-react-doctor",
      },
    ],
    options: {
      typeAware: true,
      typeCheck: true,
    },
    plugins: ["import", "jsx-a11y", "react", "typescript", "vitest"],
    rules: {
      "anti-slop/no-array-filter-map": "error",
      "anti-slop/no-reduce-accumulator-copy": "error",
      "anti-slop/no-chained-type-assertions": "error",
      "anti-slop/no-conditional-empty-object-spread": "error",
      "anti-slop/no-known-value-widening": "error",
      "anti-slop/no-module-mocking": "error",
      "anti-slop/no-object-parameters": "error",
      "anti-slop/no-reflect-apply": "error",
      "anti-slop/no-reflect-get": "error",
      "anti-slop/no-runtime-typeof": "error",
      "anti-slop/no-shape-in-symbol-names": "error",
      "anti-slop/no-unknown-parameters": "error",
      "anti-slop/no-unknown-returns": "error",
      "anti-slop/no-unknown-type-aliases": "error",
      "anti-slop/no-unsafe-dictionary-type": "error",
      "anti-slop/no-widen-then-assert": "error",
      "anti-slop/require-readable-spacing": "error",
      "anti-slop/require-safety-comment-for-type-assertion": "error",
      "import/no-named-as-default": "off",
      "import/no-named-as-default-member": "off",
      "lingui/no-expression-in-message": "error",
      "lingui/no-single-tag-to-translate": "error",
      "lingui/no-single-variables-to-translate": "error",
      "lingui/no-trans-inside-trans": "error",
      "lingui/t-call-in-function": "error",
      "no-console": "error",
      "no-unused-vars": "off",
      "oxc/no-accumulating-spread": "error",
      "react/exhaustive-deps": "error",
      "react/only-export-components": "error",
      "react/react-in-jsx-scope": "off",
      "react/rules-of-hooks": "error",
      "typescript/consistent-type-imports": "error",
      "vite-plus/prefer-vite-plus-imports": "error",
    },
    settings: {
      "react-doctor": reactDoctorSettings,
      react: {
        version: "19.0.0",
      },
    },
    overrides: [
      {
        // The router fork's tests, these included, run under its own vitest setup.
        files: ["packages/router/tests/**/*.{ts,tsx}"],
        rules: {
          "vite-plus/prefer-vite-plus-imports": "off",
        },
      },
      {
        files: ["packages/pwa/src/**/*.{ts,tsx}", "src/**/*.{ts,tsx}"],
        rules: reactDoctorConfig.rules,
      },
      {
        files: [
          "packages/pwa/src/main.tsx",
          "packages/pwa/src/routes/**/*.tsx",
          "src/main.tsx",
          "src/routes/**/*.tsx",
        ],
        rules: {
          "react/only-export-components": "off",
        },
      },
      {
        files: [
          "packages/pwa/src/**/*.{ts,tsx}",
          "packages/ui/src/**/*.{ts,tsx}",
          "packages/ui/stories/**/*.{ts,tsx}",
          "packages/mcp/src/**/*.{ts,tsx}",
          "src/**/*.{ts,tsx}",
          "stories/**/*.{ts,tsx}",
        ],
        rules: {
          // White surfaces must use the surface utilities so nested fields pick the right fill.
          "trizum-design/prefer-surface-utility": "error",
        },
      },
      {
        files: [
          "packages/pwa/src/**/*.{ts,tsx}",
          "packages/mcp/src/**/*.{ts,tsx}",
          "src/**/*.{ts,tsx}",
        ],
        rules: {
          // Apps take wrapped components from the design system; only `@trizum/ui` builds on the unstyled ones.
          "trizum-design/prefer-design-system-components": "error",
        },
      },
      {
        files: ["packages/pwa/e2e/**/*.ts", "e2e/**/*.ts", "packages/screenshots/src/**/*.ts"],
        rules: { "trizum-e2e/screen-readiness": "error" },
      },
      {
        files: ["packages/pwa/e2e/**/*.ts", "e2e/**/*.ts"],
        rules: {
          // Browser tests must survive a restyle: no styling-class selectors, no decorative CSS assertions.
          "trizum-e2e/no-class-selectors": "error",
          "trizum-e2e/no-decorative-css-assertions": "error",
        },
      },
      {
        files: ["**/*.test.{ts,tsx}"],
        rules: {
          // Test harnesses expose hook results during render and inspect mocks.
          "react/globals": "off",
          "typescript/unbound-method": "off",
        },
      },
    ],
  },
  staged: {
    "*": ["vp check --fix", stagedCatalogTasks],
  },
  plugins: [rootAppCommandGuard()],
  run: {
    cache: {
      scripts: false,
      tasks: true,
    },
    tasks: {
      "validation:status": {
        command: "trizum-validate status",
        cache: false,
      },
      check: {
        command: "trizum-validate check vp run check:workspace",
        cache: false,
      },
      "check:workspace": {
        command: "vp run --filter @trizum/pwa check && vp check",
        dependsOn: [
          "@trizum/logging#build",
          "@trizum/ui#build",
          "@trizum/pwa#codegen",
          "@trizum/revenuecat-api#generate",
        ],
      },
      dev: {
        command: "vp run @trizum/pwa#dev",
        cache: false,
      },
      "merge-preflight": {
        command: "node tools/merge-preflight.mts",
        cache: false,
      },
      "land:status": {
        command: "node tools/land/session.mts",
        cache: false,
      },
      "land:sync": {
        command: "node tools/land/sync.mts",
        cache: false,
      },
      "review:plan": {
        command: "node tools/ci/review-plan.mts",
        cache: false,
      },
      preview: {
        command: "vp run @trizum/pwa#preview",
        cache: false,
      },
      test: {
        command: "vp run test:unit && node tools/ci/review-plan.mts --after-workspace",
        cache: false,
      },
      "test:unit": {
        command: "trizum-validate test vp run test:workspace",
        cache: false,
      },
      "test:workspace": {
        command: "vp run --filter './packages/*' test",
        dependsOn: [
          "test:ci",
          "test:lint-plugins",
          "test:merge-preflight",
          "test:land",
          "test:agent-evals",
        ],
      },
      "test:ci": {
        command: "node --test tools/ci/*.test.mts",
      },
      "test:land": {
        command: "node --test tools/land/*.test.mts",
      },
      "test:agent-evals": {
        command: "node --test tools/agent-evals/*.test.mts",
      },
      "test:lint-plugins": {
        command: "node --test tools/oxlint/*.test.ts",
      },
      "test:merge-preflight": {
        command: "node --test tools/merge-preflight.test.mts",
      },
      "test:coverage": {
        command: "trizum-validate test vp run --filter './packages/*' test --coverage",
        cache: false,
      },
    },
  },
} satisfies UserConfig;

export default defineConfig(toolingConfig);
