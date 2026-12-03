import { useEffect, useState, type ReactNode } from "react";
import { UNSAFE_PortalProvider } from "react-aria";
import type { AnyRouter } from "@trizum/router";
import { StackProvider, topBackTarget, type Stack, type StackEntry } from "@trizum/router/stack";
import {
  EdgeSwipe,
  createBackGesture,
  createStackPresenter,
  type BackGesture,
  type TransitionStyle,
} from "@trizum/stack-motion";
import { StackDebugPanel } from "./StackDebugPanel.tsx";

/** Dialogs, menus and popovers render into their screen's layer, so they move with it. */
function withOverlayLayer(screen: ReactNode, getOverlayLayer: () => HTMLElement | null) {
  return <UNSAFE_PortalProvider getContainer={getOverlayLayer}>{screen}</UNSAFE_PortalProvider>;
}

/**
 * The app's stack of screens: the router's stack host, driven by the motion package, with the
 * one back gesture every source feeds (the edge swipe here, Android's system gesture natively).
 */
export function AppStack<Router extends AnyRouter>({
  stack,
  renderScreen,
  beginSheetGesture,
  backWithoutTarget,
  edgeSwipe,
  connectNativeGesture,
  transitionStyle,
  debugPanel,
}: {
  stack: Stack<Router>;
  renderScreen: (entry: StackEntry<Router>) => ReactNode;
  beginSheetGesture: Parameters<typeof createBackGesture>[0]["beginSheetGesture"];
  /** What a committed gesture does when nothing on screen answers it. */
  backWithoutTarget: () => void;
  /** Android has its own back gesture on both edges; everywhere else gets the JS edge swipe. */
  edgeSwipe: boolean;
  /** Hooks a native gesture source up to the app's back gesture. Returns its cleanup. */
  connectNativeGesture?: (backGesture: BackGesture) => () => void;
  /** The platform's own back motion: a slide on iOS, a shrink on Android. */
  transitionStyle: TransitionStyle;
  /** Development only. `off` in any build that ships. */
  debugPanel: "open" | "collapsed" | "off";
}) {
  const [{ presenter, backGesture }] = useState(() => {
    const presenter = createStackPresenter(stack, {
      style: transitionStyle,
      debug: debugPanel !== "off",
    });

    const backGesture = createBackGesture({
      beginSheetGesture,
      overlayTarget: topBackTarget,
      presenter,
      back: backWithoutTarget,
    });

    // A handle for poking at the stack from a dev console. Development only.
    if (debugPanel !== "off") {
      Object.assign(window, { __trizumStack: { stack, presenter, backGesture } });
    }

    return { presenter, backGesture };
  });

  useEffect(() => connectNativeGesture?.(backGesture), [connectNativeGesture, backGesture]);

  return (
    <>
      <StackProvider
        stack={stack}
        driver={presenter}
        renderScreen={renderScreen}
        backgroundClassName="bg-neutral-100 dark:bg-black"
        wrapScreen={withOverlayLayer}
      />
      {/* React Aria leaves this subtree interactive while a modal or sheet is open. */}
      <div data-react-aria-top-layer="true">
        {edgeSwipe ? <EdgeSwipe backGesture={backGesture} /> : null}
        {debugPanel === "off" ? null : (
          <StackDebugPanel
            coordinator={stack}
            presenter={presenter}
            backGesture={backGesture}
            initiallyOpen={debugPanel === "open"}
          />
        )}
      </div>
    </>
  );
}
