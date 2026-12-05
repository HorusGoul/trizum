import { useEffect, useRef } from "react";
import { Sheet } from "react-modal-sheet";
import { useSheetBackGesture, type SheetPosition } from "@trizum/ui/sheetBackGesture";
import { useBackTarget } from "@trizum/router/stack";

/** Render inside a `<Sheet>` that is opened by the URL: the gesture drags it down. */
export function SheetBackGestureTarget() {
  const { y, height } = Sheet.useContext();
  const position = useRef<SheetPosition | null>(null);

  useEffect(() => {
    position.current = { y, height };
  }, [y, height]);

  useBackTarget(true, useSheetBackGesture(position, 1));

  return null;
}
