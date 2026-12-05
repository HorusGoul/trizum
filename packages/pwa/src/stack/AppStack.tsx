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
import { PanePlaceholder } from "./PanePlaceholder.tsx";
import { StackDebugPanel } from "./StackDebugPanel.tsx";

/** Dialogs, menus and popovers render into their screen's layer, so they move with it. */
function withOverlayLayer(screen: ReactNode, getOverlayLayer: () => HTMLElement | null) {
  return <UNSAFE_PortalProvider getContainer={getOverlayLayer}>{screen}</UNSAFE_PortalProvider>;
}

export interface AppStackMotion {
  /** The platform's own back motion: a slide on iOS, a shrink on Android. */
  transitionStyle: TransitionStyle;
  /** Android has its own back gesture on both edges; iOS gets the JS edge swipe. */
  edgeSwipe: boolean;
  /** Hooks a native gesture source up to the app's back gesture. Returns its cleanup. */
  connectNativeGesture?: (backGesture: BackGesture) => () => void;
  beginSheetGesture: Parameters<typeof createBackGesture>[0]["beginSheetGesture"];
  /** What a committed gesture does when nothing on screen answers it. */
  backWithoutTarget: () => void;
  /** An open sheet answers Back before the stack does. */
  hasOpenSheets: () => boolean;
  /** Development only. `off` in any build that ships. */
  debugPanel: "open" | "collapsed" | "off";
}

interface AppStackProps<Router extends AnyRouter> {
  stack: Stack<Router>;
  renderScreen: (entry: StackEntry<Router>) => ReactNode;
}

const backgroundClassName = "bg-neutral-100 dark:bg-black";

/** On a wide window a screen opens beside the one it came from: up to three side by side. */
const panes = {
  sideWidth: 400,
  minMainWidth: 520,
  maxColumns: 3,
  placeholder: <PanePlaceholder />,
};

/**
 * The app's stack of screens. With `motion`, the motion package animates it and one back
 * gesture answers every source: the edge swipe here, Android's system gesture natively.
 * Without it, as in a browser, screens swap at once and Back is the browser's.
 */
export function AppStack<Router extends AnyRouter>({
  motion,
  ...props
}: AppStackProps<Router> & { motion: AppStackMotion | undefined }) {
  if (motion) return <AnimatedAppStack {...props} motion={motion} />;

  return (
    <StackProvider
      {...props}
      backgroundClassName={backgroundClassName}
      wrapScreen={withOverlayLayer}
      panes={panes}
    />
  );
}

function AnimatedAppStack<Router extends AnyRouter>({
  stack,
  renderScreen,
  motion,
}: AppStackProps<Router> & { motion: AppStackMotion }) {
  const { connectNativeGesture, debugPanel, edgeSwipe } = motion;

  const [{ presenter, backGesture }] = useState(() => {
    const presenter = createStackPresenter(stack, {
      style: motion.transitionStyle,
      debug: debugPanel !== "off",
      isBackTaken: motion.hasOpenSheets,
    });

    const backGesture = createBackGesture({
      beginSheetGesture: motion.beginSheetGesture,
      overlayTarget: topBackTarget,
      presenter,
      back: motion.backWithoutTarget,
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
        backgroundClassName={backgroundClassName}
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
