/** Space kept between a focused field and the bar or keyboard below it. */
const GAP = 24;

function scrollNow(field: HTMLElement, footer: HTMLElement | null) {
  const rect = field.getBoundingClientRect();

  // Not laid out, as in tests: there is nothing to measure.
  if (rect.height === 0) return;

  // An on-screen keyboard shrinks the visual viewport, not the layout one the footer sticks to.
  const viewport = window.visualViewport;
  const visibleTop = viewport?.offsetTop ?? 0;
  const footerRect = footer?.getBoundingClientRect();

  const visibleBottom = Math.min(
    footerRect && footerRect.height > 0 ? footerRect.top : Number.POSITIVE_INFINITY,
    viewport ? viewport.offsetTop + viewport.height : window.innerHeight,
  );

  let delta = 0;

  if (rect.bottom + GAP > visibleBottom) delta = rect.bottom + GAP - visibleBottom;
  else if (rect.top - GAP < visibleTop) delta = rect.top - GAP - visibleTop;

  if (delta !== 0) window.scrollBy({ top: delta, behavior: "smooth" });
}

/**
 * Scrolls the page so a focused field sits above `footer`, a bar stuck to the bottom of the
 * viewport, instead of behind it. Call it when the field gains focus: it waits for the
 * browser's own focus scroll, and keeps measuring whenever an on-screen keyboard resizes
 * the visual viewport while the field stays focused. Returns a cleanup for unmount.
 */
export function scrollFieldAboveFooter(field: HTMLElement, footer: HTMLElement | null): () => void {
  let stopped = false;

  const stop = () => {
    if (stopped) return;

    stopped = true;
    window.cancelAnimationFrame(frameId);
    viewport?.removeEventListener("resize", run);
    field.removeEventListener("blur", stop);
  };

  const run = () => {
    if (stopped) return;

    if (field.ownerDocument.activeElement !== field) {
      stop();

      return;
    }

    scrollNow(field, footer);
  };

  const viewport = window.visualViewport;
  const frameId = window.requestAnimationFrame(run);

  if (viewport) {
    viewport.addEventListener("resize", run);
    field.addEventListener("blur", stop);
  }

  return stop;
}
