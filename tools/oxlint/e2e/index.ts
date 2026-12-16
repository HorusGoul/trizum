import { eslintCompatPlugin } from "vite-plus/lint/plugins";

import { screenReadinessRule } from "./rules/screen-readiness.ts";
import { noClassSelectorsRule } from "./rules/no-class-selectors.ts";
import { noDecorativeCssAssertionsRule } from "./rules/no-decorative-css-assertions.ts";

/** Rules that keep browser tests coupled to behaviour instead of the visual design. */
const e2ePlugin = eslintCompatPlugin({
  meta: { name: "trizum-e2e" },
  rules: {
    "screen-readiness": screenReadinessRule,
    "no-class-selectors": noClassSelectorsRule,
    "no-decorative-css-assertions": noDecorativeCssAssertionsRule,
  },
});

export default e2ePlugin;
