import { defineRule, type ESTree } from "vite-plus/lint/plugins";

// These Playwright methods take a selector directly, bypassing locator scopes.
const selectorActions = new Set([
  "$",
  "$$",
  "$eval",
  "$$eval",
  "check",
  "click",
  "dblclick",
  "dragAndDrop",
  "fill",
  "focus",
  "hover",
  "press",
  "selectOption",
  "setChecked",
  "setInputFiles",
  "tap",
  "type",
  "uncheck",
  "waitForSelector",
]);

function propertyName(node: ESTree.MemberExpression) {
  if (!node.computed && node.property.type === "Identifier") return node.property.name;

  if (node.computed && node.property.type === "Literal") return String(node.property.value);

  return undefined;
}

function isPage(node: ESTree.Node): boolean {
  if (node.type === "Identifier") return node.name === "page";

  if (node.type === "CallExpression") return isPage(node.callee);

  return node.type === "MemberExpression" && propertyName(node) === "page";
}

export const screenReadinessRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Avoid ambiguous retained screens and fixed delays for page readiness." },
    messages: {
      unscoped:
        "Use activeScreen, activeOverlay, activeDialog, activeMenu or activeToast to scope the locator. Document any necessary page-wide exception on this line.",
      ambiguous:
        "Covered stack screens can still match this selector. Use a named role or scope the locator to the active screen or dialog.",
      delay:
        "Wait for the destination or saved state. If elapsed time itself is under test, document the exception on this line.",
    },
  },
  create(context) {
    const file = context.filename.replaceAll("\\", "/");

    const shared =
      /(?:^|\/)e2e\/(pages|harness)\//.test(file) && !file.endsWith("/harness/activeScreen.ts");

    return {
      CallExpression(node) {
        const { callee } = node;

        if (callee.type !== "MemberExpression" || !isPage(callee.object)) return;

        const method = propertyName(callee);

        if (!method) return;

        if (method === "waitForTimeout") {
          context.report({ node, messageId: "delay" });

          return;
        }

        if (
          selectorActions.has(method) ||
          (shared && (method === "locator" || method.startsWith("getBy")))
        ) {
          context.report({ node, messageId: "unscoped" });

          return;
        }

        if (method !== "locator" && method !== "getByRole") return;

        const selector = node.arguments[0];

        const text =
          selector?.type === "Literal"
            ? String(selector.value)
            : selector?.type === "TemplateLiteral" && selector.expressions.length === 0
              ? selector.quasis[0]?.value.cooked
              : null;

        if (method === "getByRole") {
          if (text !== "heading") return;

          const options = node.arguments[1];

          if (options && options.type !== "ObjectExpression") return;

          const named = options?.properties.some(
            (property) =>
              property.type === "SpreadElement" ||
              property.computed ||
              (property.key.type === "Identifier" && property.key.name === "name") ||
              (property.key.type === "Literal" && property.key.value === "name"),
          );

          if (!named) context.report({ node, messageId: "ambiguous" });

          return;
        }

        if (
          text &&
          /^(?:css=)?(?:h[1-6]|main|form|input|textarea|button|select)(?::visible)?$/i.test(
            text.trim(),
          )
        ) {
          context.report({ node, messageId: "ambiguous" });
        }
      },
    };
  },
});
