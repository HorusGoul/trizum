import type { Page, TestInfo } from "@playwright/test";

type Box = Pick<DOMRect, "left" | "right" | "top" | "bottom">;

interface Clip {
  name: string;
  bounds: Box;
  x: string;
  y: string;
}

interface Control {
  label: string;
  bounds: Box;
  clips: Clip[];
  focus?: { outline: number; shadow: string };
}

interface Violation {
  kind: "horizontal-overflow" | "control-clipped" | "focus-ring-clipped";
  label: string;
  ancestor: string;
  edge: keyof Box;
  pixels: number;
  bounds: Box;
  clip: Box;
}

export const evidenceName = "visual-qa-evidence";

export type LayoutReport = ReturnType<typeof checkLayout>;

// A ring is a sharp, centered, non-inset shadow. Exclude ordinary drop shadows.
// Computed CSS lengths are in px and functional color values may contain commas.
function ringSize(focus: Control["focus"]) {
  if (!focus) return 0;

  let size = Math.max(0, focus.outline);

  for (const layer of focus.shadow
    .replace(/\([^()]*\)/g, (color) =>
      /(?:,|\/)\s*0\)$/.test(color) && (color.includes("/") || color.split(",").length === 4)
        ? "transparent"
        : "",
    )
    .split(",")) {
    if (layer.includes("inset") || layer.includes("transparent")) continue;

    const [x, y, blur, spread] = (layer.match(/-?[\d.]+px/g) ?? []).map(Number.parseFloat);

    if (x === 0 && y === 0 && blur === 0 && spread > size) size = spread;
  }

  return size;
}

export function checkLayout(
  screen: string,
  viewport: { width: number; height: number },
  scrollWidth: number,
  controls: Control[],
) {
  const limits = { left: 0, right: viewport.width, top: 0, bottom: viewport.height };
  const violations: Violation[] = [];

  // Allow one CSS pixel for layout rounding at fractional device scales.
  if (scrollWidth > viewport.width + 1) {
    violations.push({
      kind: "horizontal-overflow",
      label: "document",
      ancestor: "viewport",
      edge: "right",
      pixels: scrollWidth - viewport.width,
      bounds: { ...limits, right: scrollWidth },
      clip: limits,
    });
  }

  for (const { label, bounds, clips, focus } of controls) {
    const ring = ringSize(focus);

    // Check each axis inside out. A real scrollport makes an offscreen item
    // reachable, but cannot undo a hard clip inside it or reveal an outline
    // beyond its last item. Vertical scrolling of the document is normal.
    for (const [axis, start, end] of [
      ["x", "left", "right"],
      ["y", "top", "bottom"],
    ] as const) {
      for (const clip of [...clips, { name: "viewport", bounds: limits, x: "clip", y: "auto" }]) {
        const mode = clip[axis];

        if (mode === "visible") continue;

        const scrollable = mode === "auto" || mode === "scroll";
        const before = clip.bounds[start] - bounds[start];
        const after = bounds[end] - clip.bounds[end];

        if (scrollable && (before > 1 || after > 1)) break;

        for (const [edge, deficit] of [
          [start, before],
          [end, after],
        ] as const) {
          const clipped = deficit > 1;
          const pixels = clipped ? deficit : deficit + ring;

          if (pixels <= 1) continue;

          violations.push({
            kind: clipped ? "control-clipped" : "focus-ring-clipped",
            label,
            ancestor: clip.name,
            edge,
            pixels: Math.round(pixels * 100) / 100,
            bounds,
            clip: clip.bounds,
          });
        }

        if (scrollable || before > 1 || after > 1) break;
      }
    }
  }

  return { screen, viewport, controls: controls.length, violations };
}

/** Read the captured state without moving focus, scrolling or dismissing an overlay. */
export async function inspectActiveScreenQa(page: Page, screen: string) {
  const snapshot = await page.evaluate(() => {
    const viewport = { width: document.documentElement.clientWidth, height: window.innerHeight };
    const scrollWidth = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
    const controls: Control[] = [];

    function visible(element: Element) {
      return (
        !element.closest("[inert], [hidden], [aria-hidden=true], [data-exiting]") &&
        element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      );
    }

    function box(element: Element): Box {
      const { left, right, top, bottom } = element.getBoundingClientRect();

      return { left, right, top, bottom };
    }

    function label(element: Element) {
      return (
        element.getAttribute("aria-label") ||
        element.getAttribute("data-testid") ||
        element.getAttribute("role") ||
        element.localName
      );
    }

    const overlays = [
      ...document.querySelectorAll('[role="dialog"], [role="menu"], [role="listbox"]'),
    ].filter(visible);

    const roots = overlays.length
      ? overlays
      : [
          ...document.querySelectorAll(
            '[data-stack-screen], [data-stack-layer], [role="application"]',
          ),
        ];

    const candidates = document.querySelectorAll(
      'button, a[href], input, select, textarea, [role="button"], [role="tab"], [role="menuitem"], [role="option"], [role="switch"], [role="checkbox"], [role="radio"]',
    );

    function overflow(mode: string, range: number) {
      return (mode === "auto" || mode === "scroll") && range <= 1 ? "clip" : mode;
    }

    candidatesLoop: for (const element of candidates) {
      if (!roots.some((root) => root.contains(element)) || !visible(element)) continue;

      const bounds = box(element);

      if (bounds.right - bounds.left <= 1 || bounds.bottom - bounds.top <= 1) continue;

      if (bounds.bottom <= 0 || bounds.top >= viewport.height) continue;

      const clips: Clip[] = [];

      for (
        let ancestor = element.parentElement;
        ancestor && ancestor !== document.documentElement;
        ancestor = ancestor.parentElement
      ) {
        const style = getComputedStyle(ancestor);

        // React Aria puts native controls inside a visually hidden wrapper.
        if (style.clip === "rect(0px, 0px, 0px, 0px)" || style.clipPath === "inset(50%)")
          continue candidatesLoop;

        if (style.overflowX === "visible" && style.overflowY === "visible") continue;
        const rect = ancestor.getBoundingClientRect();

        if (rect.width <= 1 && rect.height <= 1) continue candidatesLoop;
        const left = rect.left + ancestor.clientLeft;
        const top = rect.top + ancestor.clientTop;
        clips.push({
          name: label(ancestor),
          bounds: {
            left,
            top,
            right: left + ancestor.clientWidth,
            bottom: top + ancestor.clientHeight,
          },
          x: overflow(style.overflowX, ancestor.scrollWidth - ancestor.clientWidth),
          y: overflow(style.overflowY, ancestor.scrollHeight - ancestor.clientHeight),
        });
      }

      const control: Control = {
        label:
          element.getAttribute("aria-label") ||
          element.textContent?.trim().slice(0, 60) ||
          label(element),
        bounds,
        clips,
      };

      if (element === document.activeElement) {
        const style = getComputedStyle(element);
        const width = Number.parseFloat(style.outlineWidth);

        control.focus = {
          outline:
            width && style.outlineColor !== "rgba(0, 0, 0, 0)"
              ? width + Number.parseFloat(style.outlineOffset)
              : 0,
          shadow: style.boxShadow,
        };
      }

      controls.push(control);
    }

    return { viewport, scrollWidth, controls };
  });

  return checkLayout(screen, snapshot.viewport, snapshot.scrollWidth, snapshot.controls);
}

export async function attachVisualQaEvidence(testInfo: TestInfo, report: LayoutReport) {
  await testInfo.attach(evidenceName, {
    body: JSON.stringify(report),
    contentType: "application/json",
  });
}
