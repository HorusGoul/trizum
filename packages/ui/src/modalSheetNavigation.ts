import { createContext } from "react";

/** Lets a back gesture drag an open sheet before it commits to closing it. */
export interface ModalSheetBackGesture {
  /** A gesture starts. Catch the sheet where it is if it was still settling. */
  begin?: () => void;
  /** Follow the gesture: 0 is where it was caught, 1 is fully closed. */
  update: (progress: number) => void;
  /**
   * The gesture was abandoned, or the sheet refused to close: settle back open.
   * `velocity` is the gesture's speed at release, in progress per second.
   */
  cancel: (velocity?: number) => void;
}

export interface ModalSheetNavigation {
  /** Register an open sheet. Return true from dismiss when it accepts closing. */
  register: (dismiss: () => boolean, gesture?: ModalSheetBackGesture) => () => void;
}

export const ModalSheetNavigationContext = createContext<ModalSheetNavigation | undefined>(
  undefined,
);
