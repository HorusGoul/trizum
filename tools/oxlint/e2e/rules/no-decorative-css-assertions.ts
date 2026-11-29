import { defineRule } from "vite-plus/lint/plugins";

/**
 * Properties that express the visual design rather than behaviour. Layout and state
 * properties such as `transform`, `opacity`, `padding` and `color-scheme` stay allowed.
 */
const decorativePropertyPattern =
  /^(?:background|border|box-shadow|color$|fill$|font|outline|stroke|text-decoration|text-shadow)/;

/** Report whether a CSS property name describes decoration rather than behaviour. */
export function isDecorativeCssProperty(property: string): boolean {
  return decorativePropertyPattern.test(property.trim().toLowerCase());
}

/** Ban assertions on colours, borders and shadows, which pin the design instead of behaviour. */
export const noDecorativeCssAssertionsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow `toHaveCSS` assertions on decorative properties in browser tests; visual changes belong to the visual parity suite.",
    },
    messages: {
      decorativeCss:
        "Do not assert the decorative CSS property `{{property}}`: restyling the app breaks the test. Assert behaviour (visibility, position, state attributes) and leave the look to the visual parity suite. If the value is the behaviour under test, disable this rule on the line with a reason.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const callee = node.callee;

        if (callee.type !== "MemberExpression" || callee.computed) return;

        if (callee.property.type !== "Identifier" || callee.property.name !== "toHaveCSS") return;

        const propertyNode = node.arguments[0];

        if (propertyNode === undefined || propertyNode.type !== "Literal") return;

        const property = String(propertyNode.value);

        if (!isDecorativeCssProperty(property)) return;

        context.report({
          node,
          messageId: "decorativeCss",
          data: { property },
        });
      },
    };
  },
});
