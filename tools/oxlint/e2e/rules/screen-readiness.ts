import { defineRule, type ESTree } from "vite-plus/lint/plugins";

function isPage(node: ESTree.Node): boolean {
  if (node.type === "Identifier") return node.name === "page";

  if (node.type === "CallExpression") return isPage(node.callee);

  return (
    node.type === "MemberExpression" &&
    !node.computed &&
    node.property.type === "Identifier" &&
    node.property.name === "page"
  );
}

export const screenReadinessRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Avoid ambiguous retained screens and fixed delays for page readiness." },
    messages: {
      ambiguous:
        "Covered stack screens can still match this selector. Use a named role or scope the locator to the active screen or dialog.",
      delay:
        "Wait for the destination or saved state. If elapsed time itself is under test, document the exception on this line.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const { callee } = node;

        if (
          callee.type !== "MemberExpression" ||
          callee.computed ||
          callee.property.type !== "Identifier"
        )
          return;

        if (!isPage(callee.object)) return;

        if (callee.property.name === "waitForTimeout") {
          context.report({ node, messageId: "delay" });

          return;
        }

        if (callee.property.name !== "locator" && callee.property.name !== "getByRole") return;

        const selector = node.arguments[0];

        const text =
          selector?.type === "Literal"
            ? String(selector.value)
            : selector?.type === "TemplateLiteral" && selector.expressions.length === 0
              ? selector.quasis[0]?.value.cooked
              : null;

        if (callee.property.name === "getByRole") {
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
