import { useEffect } from "react";
import { setInteractionModality } from "react-aria";

/**
 * Keep focus rings for keyboard use only.
 *
 * React Aria treats focus that arrives without an input event just before it as
 * coming from assistive technology and shows the ring. A browser or webview also
 * moves focus on its own, for example when the app returns to the foreground, so a
 * row tapped earlier would get a ring. While the last thing the person used was a
 * pointer, focus alone does not change that.
 */
export function useKeyboardFocusRings() {
  useEffect(() => {
    let lastInput: "pointer" | "keyboard" | undefined;

    function onPointerDown() {
      lastInput = "pointer";
    }

    function onKeyDown() {
      lastInput = "keyboard";
    }

    function onFocus() {
      if (lastInput === "pointer") {
        setInteractionModality("pointer");
      }
    }

    // React Aria listens for focus on the window, so by the time this runs on the
    // document it has already classified the event, and React has not yet rendered it.
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("focus", onFocus, true);

    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("focus", onFocus, true);
    };
  }, []);
}
