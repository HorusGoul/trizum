export function focusSheetRow(menu: HTMLDivElement | null, last = false) {
  if (!menu) return;

  // Reduced motion can finish before the sheet has painted its visible frame.
  // Wait for that frame, and stop if the user has already focused a row.
  const deadline = performance.now() + 1500;
  let frame: number;

  function focusVisibleRow(container: HTMLDivElement) {
    if (container.contains(document.activeElement)) return;

    const rows = container.querySelectorAll<HTMLElement>(
      '[role="menuitem"]:not([aria-disabled="true"]), [role="option"]:not([aria-disabled="true"])',
    );

    const target =
      container.querySelector<HTMLElement>('[role="option"][aria-selected="true"]') ??
      rows[last ? rows.length - 1 : 0];

    if (target && getComputedStyle(target).visibility === "visible") {
      target.focus({ preventScroll: true });
    }

    if (!container.contains(document.activeElement) && performance.now() < deadline) {
      frame = requestAnimationFrame(() => focusVisibleRow(container));
    }
  }

  frame = requestAnimationFrame(() => focusVisibleRow(menu));

  return () => cancelAnimationFrame(frame);
}
