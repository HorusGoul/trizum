export function focusSheetRow(menu: HTMLDivElement | null, last = false) {
  if (!menu) return;

  let deadline: number | undefined;
  let frame: number;

  function focusVisibleRow(container: HTMLDivElement) {
    if (!container.isConnected || container.contains(document.activeElement)) return;

    // The sheet can stay hidden for several frames, even with reduced motion.
    // Only spend the row focus timeout once the sheet can receive focus.
    if (getComputedStyle(container).visibility !== "visible") {
      frame = requestAnimationFrame(() => focusVisibleRow(container));

      return;
    }

    deadline ??= performance.now() + 1500;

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
