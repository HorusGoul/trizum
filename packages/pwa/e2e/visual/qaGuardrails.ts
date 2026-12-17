import type { Page, TestInfo } from "@playwright/test";

type Box = Pick<DOMRect, "left" | "right" | "top" | "bottom">;

// Scroll offsets describe how far the content can still move in either direction.
type Axis = "visible" | "clip" | { min: number; max: number };

interface Clip {
  name: string;
  bounds: Box;
  x: Axis;
  y: Axis;
}

interface Control {
  label: string;
  bounds: Box;
  clips: Clip[];
  viewportY?: Axis;
  focus?: { outline: number; shadow: string; scale?: { x: number; y: number } };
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

// Scroll from the inside out. Each outer scroller moves the whole subtree,
// so retain only shifts that already fit every inner clipping boundary.
function checkAxis(
  label: string,
  bounds: Box,
  clips: Clip[],
  [axis, start, end]: readonly ["x" | "y", keyof Box, keyof Box],
  padding: number,
): Violation[] {
  let min = 0;
  let max = 0;

  for (const clip of clips) {
    const travel = clip[axis];

    if (travel === "visible") continue;

    if (travel !== "clip") {
      min += travel.min;
      max += travel.max;
    }

    const lower = clip.bounds[start] - bounds[start] + padding;
    const upper = clip.bounds[end] - bounds[end] - padding;
    // If even the best position cannot fit, report the remaining loss on
    // both edges. A ring wider than its container can be clipped on both.
    const best = Math.max(min, Math.min(max, (lower + upper) / 2));
    const violations: Violation[] = [];

    for (const [edge, pixels] of [
      [start, lower - best],
      [end, best - upper],
    ] as const) {
      if (pixels <= 1) continue;
      violations.push({
        kind: padding ? "focus-ring-clipped" : "control-clipped",
        label,
        ancestor: clip.name,
        edge,
        pixels: Math.round(pixels * 100) / 100,
        bounds,
        clip: clip.bounds,
      });
    }

    if (violations.length) return violations;

    min = Math.max(min, lower);
    max = Math.min(max, upper);

    // Preserve a reachable position when the only discrepancy is rounding.
    if (min > max) {
      min = best;
      max = best;
    }
  }

  return [];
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

  let focusedRing = 0;

  for (const { label, bounds, clips, focus, viewportY = "clip" } of controls) {
    const ring = ringSize(focus);

    if (focus) focusedRing = ring;

    const constraints: Clip[] = [
      ...clips,
      { name: "viewport", bounds: limits, x: "clip", y: viewportY },
    ];

    for (const edges of [
      ["x", "left", "right"],
      ["y", "top", "bottom"],
    ] as const) {
      const clipped = checkAxis(label, bounds, constraints, edges, 0);

      if (clipped.length) violations.push(...clipped);
      else if (ring) {
        const padding = ring * (focus?.scale?.[edges[0]] ?? 1);
        violations.push(...checkAxis(label, bounds, constraints, edges, padding));
      }
    }
  }

  return { screen, viewport, controls: controls.length, focusedRing, violations };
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

    // Client and scroll metrics use layout pixels. The rendered border box
    // includes axis-aligned scaling from the element and all its ancestors.
    function viewportScale(element: Element, bounds: Box) {
      if (!(element instanceof HTMLElement)) return { x: 1, y: 1 };

      return {
        x: element.offsetWidth ? (bounds.right - bounds.left) / element.offsetWidth : 1,
        y: element.offsetHeight ? (bounds.bottom - bounds.top) / element.offsetHeight : 1,
      };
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

    function travel(mode: string, offset: number, range: number, reversed = false): Axis {
      if (mode === "visible") return "visible";

      if ((mode !== "auto" && mode !== "scroll") || range <= 0) return "clip";

      return reversed ? { min: offset, max: offset + range } : { min: offset - range, max: offset };
    }

    const fixedContainerProperties = [
      "transform",
      "translate",
      "scale",
      "rotate",
      "perspective",
      "filter",
      "backdrop-filter",
    ];

    function containsFixed(style: CSSStyleDeclaration, paint: boolean) {
      if (paint || style.contain.includes("layout")) return true;

      const changes = style.willChange.split(/,\s*/);

      if (changes.includes("contain")) return true;

      return fixedContainerProperties.some((property) => {
        const value = style.getPropertyValue(property);

        return (value !== "" && value !== "none") || changes.includes(property);
      });
    }

    const root = document.scrollingElement ?? document.documentElement;
    const rootOverflow = getComputedStyle(root).overflowY;

    const documentY = travel(
      rootOverflow === "visible" ? "auto" : rootOverflow,
      root.scrollTop,
      root.scrollHeight - viewport.height,
    );

    candidatesLoop: for (const candidate of candidates) {
      if (!roots.some((root) => root.contains(candidate)) || !visible(candidate)) continue;

      // React Aria focuses a visually hidden native input. Its label paints
      // the keyboard outline on the adjacent checkbox or switch indicator.
      const focused = candidate === document.activeElement;

      const owner =
        focused && candidate.matches('input[type="checkbox"], input[type="radio"]')
          ? candidate.closest("label[data-focus-visible]")
          : null;

      const indicator =
        owner &&
        [...owner.children].find(
          (child) =>
            !child.contains(candidate) &&
            visible(child) &&
            getComputedStyle(child).outlineStyle !== "none",
        );

      const element = indicator || candidate;
      const bounds = box(element);

      if (bounds.right - bounds.left <= 1 || bounds.bottom - bounds.top <= 1) continue;

      let fixed = getComputedStyle(element).position === "fixed";

      const clips: Clip[] = [];

      for (
        let ancestor = element.parentElement;
        ancestor && ancestor !== document.documentElement;
        ancestor = ancestor.parentElement
      ) {
        const style = getComputedStyle(ancestor);

        const paint =
          style.contentVisibility === "auto" || /\b(paint|strict|content)\b/.test(style.contain);

        // A fixed subtree escapes clips until it reaches its containing block.
        if (fixed && !containsFixed(style, paint)) continue;
        fixed = style.position === "fixed";

        // React Aria puts native controls inside a visually hidden wrapper.
        if (style.clip === "rect(0px, 0px, 0px, 0px)" || style.clipPath === "inset(50%)")
          continue candidatesLoop;

        // Paint containment clips even visible overflow. Preserve the travel
        // of real scrollports, including those with paint containment.
        const overflowX = paint && style.overflowX === "visible" ? "clip" : style.overflowX;
        const overflowY = paint && style.overflowY === "visible" ? "clip" : style.overflowY;

        if (overflowX === "visible" && overflowY === "visible") continue;
        const rect = ancestor.getBoundingClientRect();

        if (rect.width <= 1 && rect.height <= 1) continue candidatesLoop;
        const { x, y } = viewportScale(ancestor, rect);
        const left = rect.left + ancestor.clientLeft * x;
        const top = rect.top + ancestor.clientTop * y;
        clips.push({
          name: label(ancestor),
          bounds: {
            left,
            top,
            right: left + ancestor.clientWidth * x,
            bottom: top + ancestor.clientHeight * y,
          },
          x: travel(
            overflowX,
            ancestor.scrollLeft * x,
            (ancestor.scrollWidth - ancestor.clientWidth) * x,
            style.direction === "rtl",
          ),
          y: travel(
            overflowY,
            ancestor.scrollTop * y,
            (ancestor.scrollHeight - ancestor.clientHeight) * y,
            style.flexDirection === "column-reverse",
          ),
        });
      }

      const control: Control = {
        label:
          candidate.getAttribute("aria-label") ||
          (owner ?? candidate).textContent?.trim().slice(0, 60) ||
          label(candidate),
        bounds,
        clips,
        viewportY: fixed ? "clip" : documentY,
      };

      if (focused) {
        const style = getComputedStyle(element);
        const width = Number.parseFloat(style.outlineWidth);

        control.focus = {
          scale: viewportScale(element, bounds),
          outline:
            width && style.outlineStyle !== "none" && style.outlineColor !== "rgba(0, 0, 0, 0)"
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
