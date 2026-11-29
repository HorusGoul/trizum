import { eslintCompatPlugin } from "vite-plus/lint/plugins";

import { preferSurfaceUtilityRule } from "./rules/prefer-surface-utility.ts";

/** Rules that keep application styling on the shared design-language primitives. */
const designPlugin = eslintCompatPlugin({
  meta: { name: "trizum-design" },
  rules: {
    "prefer-surface-utility": preferSurfaceUtilityRule,
  },
});

export default designPlugin;
