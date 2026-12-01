import { createContext } from "react";

/** Lets a back gesture drag an open sheet before it commits to closing it. */
export interface ModalSheetBackGesture {
  /** Follow the gesture: 0 is fully open, 1 is fully closed. */
  update: (progress: number) => void;
  /** The gesture was abandoned, or the sheet refused to close: settle back open. */
  cancel: () => void;
}

export interface ModalSheetNavigation {
  /** Register an open sheet. Return true from dismiss when it accepts closing. */
  register: (dismiss: () => boolean, gesture?: ModalSheetBackGesture) => () => void;
}

export const ModalSheetNavigationContext = createContext<ModalSheetNavigation | undefined>(
  undefined,
);
