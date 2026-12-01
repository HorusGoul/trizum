import { defineRule } from "vite-plus/lint/plugins";

const unstyledSource = "react-aria-components";

/**
 * React Aria components that `@trizum/ui` wraps, keyed by the unstyled name and
 * pointing at the module that exports the styled one. The unstyled versions
 * ship without the surface, shadow, radius, or open and close motion.
 */
const designSystemModules = new Map([
  ["Calendar", "@trizum/ui/Calendar"],
  ["Checkbox", "@trizum/ui/Checkbox"],
  ["CheckboxGroup", "@trizum/ui/Checkbox"],
  ["DatePicker", "@trizum/ui/DatePicker"],
  ["DateRangePicker", "@trizum/ui/DatePicker"],
  ["ListBox", "@trizum/ui/ListBox"],
  ["ListBoxItem", "@trizum/ui/ListBox"],
  ["Menu", "@trizum/ui/Menu"],
  ["MenuItem", "@trizum/ui/Menu"],
  ["Popover", "@trizum/ui/Popover"],
  ["RangeCalendar", "@trizum/ui/Calendar"],
  ["Select", "@trizum/ui/Select"],
  ["SelectValue", "@trizum/ui/Select"],
  ["Switch", "@trizum/ui/Switch"],
  ["Tooltip", "@trizum/ui/Tooltip"],
]);

/** Require the design-system wrapper when one exists for a React Aria component. */
export const preferDesignSystemComponentsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require the `@trizum/ui` component instead of the unstyled `react-aria-components` one it wraps.",
    },
    messages: {
      preferDesignSystem:
        "Import `{{name}}` from `{{module}}` instead of `react-aria-components`. The unstyled component skips the design system's surface, shadow, and open and close motion.",
    },
  },
  createOnce(context) {
    return {
      ImportDeclaration(node) {
        if (node.source.value !== unstyledSource) return;

        if (node.importKind === "type") return;

        for (const specifier of node.specifiers) {
          if (specifier.type !== "ImportSpecifier") continue;

          if (specifier.importKind === "type") continue;

          if (specifier.imported.type !== "Identifier") continue;

          const name = specifier.imported.name;
          const module = designSystemModules.get(name);

          if (module === undefined) continue;

          context.report({
            node: specifier,
            messageId: "preferDesignSystem",
            data: { name, module },
          });
        }
      },
    };
  },
});
