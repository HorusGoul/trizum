import { defineRule } from "vite-plus/lint/plugins";

const lightBackground = "bg-white";
const surfaceDarkBackground = "dark:bg-neutral-900";
const overlayDarkBackground = "dark:bg-neutral-800";

/**
 * Return the class list rewritten to use a surface utility, or null when it does not
 * spell out a white surface by hand.
 */
export function rewriteSurfaceClasses(classes: string): string | null {
  const tokens = classes.split(/\s+/).filter((token) => token !== "");

  if (!tokens.includes(lightBackground)) return null;

  const isSurface = tokens.includes(surfaceDarkBackground);
  const isOverlay = tokens.includes(overlayDarkBackground);

  if (isSurface === isOverlay) return null;

  const utility = isSurface ? "surface" : "surface-overlay";

  const kept = tokens.filter(
    (token) =>
      token !== lightBackground &&
      token !== surfaceDarkBackground &&
      token !== overlayDarkBackground &&
      token !== "surface" &&
      token !== "surface-overlay",
  );

  return [utility, ...kept].join(" ");
}

/** Require the surface utilities so nested fields always learn what they sit on. */
export const preferSurfaceUtilityRule = defineRule({
  meta: {
    type: "problem",
    fixable: "code",
    docs: {
      description:
        "Require the `surface` / `surface-overlay` utilities instead of a hand-written white surface background.",
    },
    messages: {
      preferSurface:
        "Use `{{utility}}` instead of `bg-white {{dark}}`. The utility paints the same background and tells nested fields to switch to the grey fill; the raw pair leaves white fields invisible on a white surface.",
    },
  },
  createOnce(context) {
    return {
      Literal(node) {
        if ("regex" in node) return;

        const text = context.sourceCode.getText(node);
        const quote = text[0];

        if (quote !== '"' && quote !== "'") return;

        const classes = text.slice(1, -1);
        const rewritten = rewriteSurfaceClasses(classes);

        if (rewritten === null) return;

        const utility = rewritten.split(" ")[0] ?? "surface";

        context.report({
          node,
          messageId: "preferSurface",
          data: {
            utility,
            dark: utility === "surface" ? surfaceDarkBackground : overlayDarkBackground,
          },
          fix: (fixer) => fixer.replaceText(node, `${quote}${rewritten}${quote}`),
        });
      },
      TemplateElement(node) {
        const classes = node.value.raw;
        const rewritten = rewriteSurfaceClasses(classes);

        if (rewritten === null) return;

        const utility = rewritten.split(" ")[0] ?? "surface";

        // Template chunks keep their surrounding whitespace, so they are reported without a fix.
        context.report({
          node,
          messageId: "preferSurface",
          data: {
            utility,
            dark: utility === "surface" ? surfaceDarkBackground : overlayDarkBackground,
          },
        });
      },
    };
  },
});
