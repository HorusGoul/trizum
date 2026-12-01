// PROTOTYPE — throwaway. See ./README.md.

import { animate } from "motion/react";
import { Sheet } from "react-modal-sheet";
import { sheetTweenConfig } from "@trizum/ui/sheetMotion";
import { useBackGestureTarget } from "./backGestureTargets.ts";

/** Render inside a `<Sheet>` that is opened by the URL: the gesture drags it down. */
export function SheetBackGestureTarget() {
  const { y, height } = Sheet.useContext();

  useBackGestureTarget(true, {
    update: (progress) => y.set(progress * (height || window.innerHeight)),
    cancel: () => {
      animate(y, 0, sheetTweenConfig);
    },
  });

  return null;
}
