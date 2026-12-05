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

// TanStack Router's own test suites, run against the fork as conformance tests. They are not
// type-checked against the fork's types yet, so lint (which type-checks) skips them.
const routerForkLintIgnorePatterns = ["packages/router-dev/tests/tanstack*/**"];

// Run by plain vitest (`vp exec vitest`), so they import from vitest, not vite-plus.
const routerForkVitestFiles = [
  "packages/router-dev/vitest.config.ts",
  "packages/router-dev/vitest.tanstack.config.ts",
  "packages/router/tests/**/*.{ts,tsx}",
  "packages/router-core/tests/**/*.{ts,tsx}",
  "packages/router-dev/tests/**/*.{ts,tsx}",
  "packages/router-history/tests/**/*.{ts,tsx}",
  "packages/router-plugin/tests/**/*.{ts,tsx}",
];

// The router fork without the stack of screens, which already follows every rule.
const routerForkFiles = [
  "packages/router/src/*.{ts,tsx}",
  "packages/router/tests/*.{ts,tsx}",
  "packages/router-core/**/*.{ts,tsx,mts,mjs}",
  "packages/router-dev/**/*.{ts,tsx,mts,mjs}",
  "packages/router-history/**/*.{ts,tsx,mts,mjs}",
  "packages/router-plugin/**/*.{ts,tsx,mts,mjs}",
];

// TODO: rules the router fork still breaks. Each is fixed in the fork and dropped from this list.
const routerForkPendingRules = {
  "anti-slop/no-chained-type-assertions": "off",
  "anti-slop/no-conditional-empty-object-spread": "off",
  "anti-slop/no-known-value-widening": "off",
  "anti-slop/no-module-mocking": "off",
  "anti-slop/no-object-parameters": "off",
  "anti-slop/no-runtime-typeof": "off",
  "anti-slop/no-shape-in-symbol-names": "off",
  "anti-slop/no-unknown-parameters": "off",
  "anti-slop/no-unknown-returns": "off",
  "anti-slop/no-unsafe-dictionary-type": "off",
  "anti-slop/require-readable-spacing": "off",
  "anti-slop/require-safety-comment-for-type-assertion": "off",
  "no-console": "off",
  "react/exhaustive-deps": "off",
  "react/immutability": "off",
  "react/only-export-components": "off",
  "react/refs": "off",
  "typescript/consistent-type-imports": "off",
  "typescript/no-floating-promises": "off",
  "typescript/no-redundant-type-constituents": "off",
  "typescript/no-this-alias": "off",
  "typescript/no-useless-empty-export": "off",
  "typescript/unbound-method": "off",
  "vitest/require-mock-type-parameters": "off",
} as const;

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
    ignorePatterns: [...ignorePatterns, ...routerForkLintIgnorePatterns],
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
        files: routerForkFiles,
        rules: routerForkPendingRules,
      },
      {
        // The router fork's tests run under its own vitest setup, not Vite+'s.
        files: routerForkVitestFiles,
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
    "*": ["vp check --fix", () => "vp run lingui:extract"],
  },
  plugins: [rootAppCommandGuard()],
  run: {
    cache: {
      scripts: false,
      tasks: true,
    },
    tasks: {
      check: {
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
      preview: {
        command: "vp run @trizum/pwa#preview",
        cache: false,
      },
      test: {
        command: "vp run --filter './packages/*' test",
        dependsOn: ["test:lint-plugins"],
      },
      "test:lint-plugins": {
        command: "node --test tools/oxlint/*.test.ts",
      },
      "test:coverage": {
        command: "vp run --filter './packages/*' test --coverage",
      },
    },
  },
} satisfies UserConfig;

export default defineConfig(toolingConfig);
