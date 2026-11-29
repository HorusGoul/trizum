import { defineRule, type ESTree } from "vite-plus/lint/plugins";

const selectorMethods = new Set([
  "$",
  "$$",
  "closest",
  "frameLocator",
  "locator",
  "matches",
  "querySelector",
  "querySelectorAll",
]);

/** Classes owned by third-party libraries are stable hooks, unlike our styling classes. */
const allowedClassPatterns = [/^react-modal-sheet-/];

const nonCssEnginePattern = /^\s*(?:text=|xpath=|\/\/|role=|id=|data-testid=)/;
const classSelectorPattern = /\.(-?[_a-zA-Z][\w-]*)/g;

function readStaticText(node: ESTree.Node): string | null {
  if (node.type === "Literal") return "regex" in node ? null : String(node.value);

  if (node.type === "TemplateLiteral") {
    return node.quasis.map((quasi) => quasi.value.cooked ?? "").join("${}");
  }

  return null;
}

/** Return the first class name used in a CSS selector, ignoring attribute values and strings. */
export function findStyleClassInSelector(selector: string): string | null {
  if (nonCssEnginePattern.test(selector)) return null;

  const withoutAttributes = selector.replace(/\[[^\]]*\]/g, "[]").replace(/"[^"]*"|'[^']*'/g, '""');

  for (const match of withoutAttributes.matchAll(classSelectorPattern)) {
    const className = match[1];

    if (className === undefined) continue;

    if (allowedClassPatterns.some((pattern) => pattern.test(className))) continue;

    return className;
  }

  return null;
}

/** Ban locating elements by styling class, which breaks whenever the design changes. */
export const noClassSelectorsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow CSS class selectors in browser tests; locate elements by role, label, text, or a data attribute.",
    },
    messages: {
      classSelector:
        "Do not locate elements by the styling class `.{{className}}`: restyling the app breaks the test. Use a role, label or text locator, or add a `data-testid` / `data-*` attribute to the component.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const callee = node.callee;

        if (callee.type !== "MemberExpression" || callee.computed) return;

        if (callee.property.type !== "Identifier") return;

        if (!selectorMethods.has(callee.property.name)) return;

        const selectorNode = node.arguments[0];

        if (selectorNode === undefined) return;

        const selector = readStaticText(selectorNode);

        if (selector === null) return;

        const className = findStyleClassInSelector(selector);

        if (className === null) return;

        context.report({ node: selectorNode, messageId: "classSelector", data: { className } });
      },
    };
  },
});
