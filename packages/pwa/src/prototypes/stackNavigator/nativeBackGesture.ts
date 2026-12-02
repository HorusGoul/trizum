// PROTOTYPE — throwaway. See ./README.md.
//
// Android: connects the system back gesture (PredictiveBackPlugin in the
// mobile wrapper) to the app's back gesture. iOS needs nothing here: its edge
// swipe is the JS strip in StackHost, which works inside the web view.

import { App } from "@capacitor/app";
import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import type { BackGesture } from "./backGesture.ts";

interface BackEvent {
  progress: number;
  swipeEdge: "left" | "right";
  touchY: number;
}

interface PredictiveBackPlugin {
  setEnabled: (options: { enabled: boolean }) => Promise<void>;
  addListener: ((
    event: "backStarted" | "backProgressed",
    listener: (event: BackEvent) => void,
  ) => Promise<PluginListenerHandle>) &
    ((
      event: "backCancelled" | "backInvoked",
      listener: () => void,
    ) => Promise<PluginListenerHandle>);
}

const PredictiveBack = registerPlugin<PredictiveBackPlugin>("PredictiveBack");

export function connectAndroidBackGesture({
  backGesture,
  canHandleBack,
  onChange,
}: {
  backGesture: BackGesture;
  /** False when Back would leave the app: the system then plays its back-to-home preview. */
  canHandleBack: () => boolean;
  /** Subscribes to everything `canHandleBack` depends on. */
  onChange: (listener: () => void) => () => void;
}) {
  // This plugin replaces the App plugin's commit-only back handler.
  void App.toggleBackButtonHandler({ enabled: false });

  let enabled: boolean | undefined;

  const sync = () => {
    const next = canHandleBack();

    if (next === enabled) return;

    enabled = next;
    void PredictiveBack.setEnabled({ enabled: next });
  };

  const handles = [
    PredictiveBack.addListener("backStarted", ({ swipeEdge }) => backGesture.begin(swipeEdge)),
    PredictiveBack.addListener("backProgressed", ({ progress }) => backGesture.update(progress)),
    PredictiveBack.addListener("backCancelled", () => backGesture.end(false)),
    PredictiveBack.addListener("backInvoked", () => {
      // Three-button navigation and older Android commit without any gesture.
      if (backGesture.getState().target === undefined) backGesture.begin();

      backGesture.end(true);
    }),
  ];

  const unsubscribe = onChange(sync);
  sync();

  return () => {
    unsubscribe();
    handles.forEach((handle) => void handle.then((listener) => listener.remove()));
    void PredictiveBack.setEnabled({ enabled: false });
    void App.toggleBackButtonHandler({ enabled: true });
  };
}
