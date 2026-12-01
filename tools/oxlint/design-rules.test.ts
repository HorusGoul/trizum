/// <reference types="node" />

import { describe, it } from "node:test";
import { RuleTester } from "vite-plus/lint/plugins-dev";
import { preferDesignSystemComponentsRule } from "./design/rules/prefer-design-system-components.ts";
import { preferSurfaceUtilityRule } from "./design/rules/prefer-surface-utility.ts";

RuleTester.describe = (name, run) => {
  void describe(name, run);
};

RuleTester.it = (name, run) => {
  void it(name, run);
};

const tester = new RuleTester();

tester.run("prefer-surface-utility", preferSurfaceUtilityRule, {
  valid: [
    'const card = "surface rounded-3xl p-5";',
    'const menu = "surface-overlay shadow-overlay rounded-3xl";',
    'const thumb = "size-5 rounded-full bg-white";',
    'const hover = "bg-neutral-50 dark:bg-neutral-800";',
    'const field = "bg-white dark:bg-white/10";',
  ],
  invalid: [
    {
      code: 'const card = "rounded-3xl bg-white p-5 dark:bg-neutral-900";',
      output: 'const card = "surface rounded-3xl p-5";',
      errors: [{ messageId: "preferSurface" }],
    },
    {
      code: 'const menu = "bg-white shadow-overlay dark:bg-neutral-800";',
      output: 'const menu = "surface-overlay shadow-overlay";',
      errors: [{ messageId: "preferSurface" }],
    },
    {
      code: 'const card = "surface bg-white dark:bg-neutral-900";',
      output: 'const card = "surface";',
      errors: [{ messageId: "preferSurface" }],
    },
    {
      code: "const card = `rounded-3xl bg-white dark:bg-neutral-900 ${extra}`;",
      output: null,
      errors: [{ messageId: "preferSurface" }],
    },
  ],
});

tester.run("prefer-design-system-components", preferDesignSystemComponentsRule, {
  valid: [
    'import { Popover } from "@trizum/ui/Popover";',
    'import { MenuTrigger, Dialog, Button } from "react-aria-components";',
    {
      code: 'import type { PopoverProps } from "react-aria-components";',
      filename: "types.ts",
    },
    {
      code: 'import { MenuTrigger, type Popover } from "react-aria-components";',
      filename: "types.ts",
    },
  ],
  invalid: [
    {
      code: 'import { MenuTrigger, Popover } from "react-aria-components";',
      errors: [
        {
          messageId: "preferDesignSystem",
          data: { name: "Popover", module: "@trizum/ui/Popover" },
        },
      ],
    },
    {
      code: 'import { Menu as AriaMenu, MenuItem, Select } from "react-aria-components";',
      errors: [
        { messageId: "preferDesignSystem" },
        { messageId: "preferDesignSystem" },
        { messageId: "preferDesignSystem" },
      ],
    },
  ],
});
