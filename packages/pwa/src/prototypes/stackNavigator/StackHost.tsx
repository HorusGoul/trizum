// PROTOTYPE — throwaway. See ./README.md.

import {
  Activity,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { UNSAFE_PortalProvider } from "react-aria";
import { createBackGesture, type BackGesture } from "./backGesture.ts";
import { topBackGestureTarget } from "./backGestureTargets.ts";
import type { StackCoordinator, StackEntry } from "./stackCoordinator.ts";
import { StackPresentationContext } from "./stackPresentationContext.ts";
import {
  createStackPresenter,
  type StackPresenter,
  type TransitionStyle,
} from "./stackPresenter.ts";

const EDGE_WIDTH = 14;
const DRAG_SLOP = 8;

export function StackHost<Router>({
  coordinator,
  renderScreen,
  whenScreenReady,
  beginSheetGesture,
  backWithoutTarget,
  edgeSwipe,
  connectNativeGesture,
  transitionStyle,
  debugPanel,
}: {
  coordinator: StackCoordinator<Router>;
  renderScreen: (entry: StackEntry<Router>) => ReactNode;
  whenScreenReady: (router: Router) => Promise<void>;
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
    const presenter = createStackPresenter(coordinator, whenScreenReady, {
      style: transitionStyle,
      debug: debugPanel !== "off",
    });

    const backGesture = createBackGesture({
      beginSheetGesture,
      overlayTarget: topBackGestureTarget,
      presenter,
      back: backWithoutTarget,
    });

    // A handle for poking at the prototype from a dev console. Development only.
    if (debugPanel !== "off") {
      Object.assign(window, { __PROTOTYPE_stack: { coordinator, presenter, backGesture } });
    }

    return { presenter, backGesture };
  });

  const stack = useSyncExternalStore(coordinator.subscribe, coordinator.getSnapshot);
  const phase = useSyncExternalStore(presenter.subscribe, () => presenter.getState().phase);
  const settings = useSyncExternalStore(presenter.subscribe, () => presenter.getState().settings);

  useLayoutEffect(() => {
    presenter.sync();
  }, [presenter, stack]);

  useEffect(() => connectNativeGesture?.(backGesture), [connectNativeGesture, backGesture]);

  useLayoutEffect(() => {
    history.scrollRestoration = "manual";

    const onScroll = () => {
      if (presenter.getState().phase === "idle") coordinator.saveScroll(window.scrollY);
    };

    window.addEventListener("scroll", onScroll, { passive: true });

    return () => window.removeEventListener("scroll", onScroll);
  }, [coordinator, presenter]);

  const showBelow = phase === "gesture" || phase === "settling" || stack.transition === "push";

  // Sorted by creation so a screen never moves in the DOM when its role changes:
  // moving a node would reset the scroll offsets inside it.
  const screens = [stack.kept, stack.below, stack.top, stack.leaving]
    .filter((entry) => entry !== undefined)
    .sort((a, b) => a.id - b.id);

  return (
    <>
      {/* The fixed boxes ignore input so an empty one never blocks what is under it; their content takes it. */}
      <style>
        {
          "[data-prototype-layer] > *, [data-prototype-overlay-content] > * { pointer-events: auto; }"
        }
      </style>
      {screens.map((entry) => {
        const placement =
          entry === stack.base ? "flow" : entry.presentation === "modal" ? "overlay" : "parked";

        return (
          <Screen
            key={entry.id}
            entry={entry}
            placement={placement}
            zIndex={
              entry === stack.leaving ? 4 : entry === stack.base ? 2 : entry === stack.top ? 3 : 0
            }
            visible={
              entry === stack.base ||
              entry === stack.top ||
              entry === stack.leaving ||
              (entry === stack.below && showBelow)
            }
            warm={entry === stack.below && settings.below === "warm"}
            covered={entry === stack.base && entry !== stack.top}
            moving={phase !== "idle"}
            presenter={presenter}
          >
            {renderScreen(entry)}
          </Screen>
        );
      })}
      <div
        ref={(element) => presenter.registerDim(element)}
        style={{
          position: "fixed",
          inset: 0,
          zIndex: stack.leaving ? 3 : 1,
          background: "black",
          opacity: 0,
          pointerEvents: "none",
        }}
      />
      {/* React Aria leaves this subtree interactive while a modal or sheet is open. */}
      <div data-react-aria-top-layer="true">
        {edgeSwipe ? <EdgeSwipe backGesture={backGesture} /> : null}
        {debugPanel === "off" ? null : (
          <DebugPanel
            coordinator={coordinator}
            presenter={presenter}
            backGesture={backGesture}
            initiallyOpen={debugPanel === "open"}
          />
        )}
      </div>
    </>
  );
}

/**
 * One entry of the stack, in one of three placements:
 * - `flow`: the topmost screen. It stays in normal document flow so the app
 *   keeps scrolling the window.
 * - `parked`: a screen under it, in a fixed viewport-sized box scrolled to the
 *   offset it had when it was left.
 * - `overlay`: a modal entry. It renders over the flow screen and has no
 *   background of its own.
 *
 * Every entry also owns an overlay layer. Its modals, menus and popovers portal
 * there instead of into <body>, so they move, hide and stack with their entry.
 */
function Screen<Router>({
  entry,
  placement,
  zIndex,
  visible,
  warm,
  covered,
  moving,
  presenter,
  children,
}: {
  /** A gesture or transition is in progress. */
  moving: boolean;
  entry: StackEntry<Router>;
  placement: "flow" | "parked" | "overlay";
  zIndex: number;
  visible: boolean;
  warm: boolean;
  /** A modal entry sits on top of this screen, so it must not take input. */
  covered: boolean;
  presenter: StackPresenter;
  children: ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const background = useRef<HTMLDivElement>(null);
  const parked = placement === "parked";

  useLayoutEffect(() => {
    if (placement === "flow") window.scrollTo(0, entry.scrollY);
  }, [placement, entry]);

  useLayoutEffect(() => {
    if (!parked || !visible || !scroller.current) return;

    scroller.current.scrollTop = entry.scrollY;
    presenter.markRevealed();
  }, [parked, visible, entry, presenter]);

  // In flow the screen's box is one viewport tall and its content overflows it,
  // so a background on the box stops there. Idle, the page background fills in.
  // While screens move over each other it must reach the end of the content,
  // or the screen underneath shows through the lower part of a scrolled page.
  useLayoutEffect(() => {
    if (!background.current || !scroller.current) return;

    background.current.style.height =
      placement === "flow" && moving ? `${scroller.current.scrollHeight}px` : "100%";
  }, [placement, moving]);

  const fixed = {
    position: "fixed",
    inset: 0,
    zIndex,
    pointerEvents: "none",
    visibility: visible ? "visible" : "hidden",
  } as const;

  return (
    <Activity mode={visible || warm ? "visible" : "hidden"}>
      <StackPresentationContext value={entry.presentation}>
        <UNSAFE_PortalProvider getContainer={() => layer.current}>
          <div
            ref={(element) => {
              presenter.register(entry.id, "screen", element);

              return () => presenter.register(entry.id, "screen", null);
            }}
            data-prototype-screen={`${entry.id}:${placement}`}
            inert={covered || undefined}
            style={
              placement === "flow"
                ? {
                    position: "relative",
                    zIndex,
                    height: "100%",
                    // Keeps one rasterised layer while it scales, instead of re-drawing text every frame.
                    willChange: moving ? "transform" : undefined,
                  }
                : { ...fixed, overflow: "hidden", willChange: "transform" }
            }
          >
            {placement === "overlay" ? null : (
              <div
                ref={background}
                aria-hidden="true"
                className="bg-neutral-100 dark:bg-black"
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  right: 0,
                  height: "100%",
                  zIndex: -1,
                }}
              />
            )}
            <div
              ref={scroller}
              data-prototype-overlay-content={placement === "overlay" ? "" : undefined}
              style={
                parked ? { position: "absolute", inset: 0, overflow: "hidden" } : { height: "100%" }
              }
            >
              {children}
            </div>
          </div>
        </UNSAFE_PortalProvider>
      </StackPresentationContext>
      <div
        ref={(element) => {
          layer.current = element;
          presenter.register(entry.id, "layer", element);

          return () => presenter.register(entry.id, "layer", null);
        }}
        data-prototype-layer={entry.id}
        inert={covered || undefined}
        style={fixed}
      />
    </Activity>
  );
}

/** Stand-in for an iOS edge pan: drag from the left edge to peek the screen below. */
function EdgeSwipe({ backGesture }: { backGesture: BackGesture }) {
  const drag = useRef<{ startX: number; samples: { x: number; at: number }[]; active: boolean }>(
    null,
  );

  function finish(commit: boolean) {
    if (drag.current?.active) backGesture.end(commit);

    drag.current = null;
  }

  return (
    <div
      style={{
        position: "fixed",
        left: 0,
        top: 0,
        bottom: 0,
        width: EDGE_WIDTH,
        zIndex: 2147483000,
        touchAction: "none",
      }}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { startX: event.clientX, samples: [], active: false };
      }}
      onPointerMove={(event) => {
        const current = drag.current;

        if (!current) return;

        const distance = event.clientX - current.startX;

        if (!current.active) {
          if (distance < DRAG_SLOP) return;

          backGesture.begin();
          current.active = true;
        }

        current.samples.push({ x: event.clientX, at: event.timeStamp });
        current.samples = current.samples.slice(-5);
        backGesture.update((distance - DRAG_SLOP) / window.innerWidth);
      }}
      onPointerUp={() => {
        const samples = drag.current?.samples ?? [];
        const first = samples[0];
        const last = samples.at(-1);

        const velocity =
          first && last && last.at > first.at ? (last.x - first.x) / (last.at - first.at) : 0;

        finish(velocity > 0.4 || (backGesture.getState().progress > 0.5 && velocity > -0.2));
      }}
      onPointerCancel={() => finish(false)}
    />
  );
}

function DebugPanel<Router>({
  coordinator,
  presenter,
  backGesture,
  initiallyOpen,
}: {
  coordinator: StackCoordinator<Router>;
  presenter: StackPresenter;
  backGesture: BackGesture;
  initiallyOpen: boolean;
}) {
  const stack = useSyncExternalStore(coordinator.subscribe, coordinator.getSnapshot);
  const state = useSyncExternalStore(presenter.subscribe, presenter.getState);
  const gesture = useSyncExternalStore(backGesture.subscribe, backGesture.getState);
  const [open, setOpen] = useState(initiallyOpen);

  const describe = (label: string, entry: StackEntry<Router> | undefined) =>
    entry
      ? `${label} #${entry.id} ${entry.presentation}${entry.synthetic ? "(backdrop)" : ""} @${entry.index}${entry.currentIndex > entry.index ? `..${entry.currentIndex}` : ""} y=${Math.round(entry.scrollY)} ${entry.location.href}`
      : `${label} —`;

  return (
    <div
      style={{
        position: "fixed",
        right: 8,
        // Clear of bottom sheets and of the close and menu buttons in the top corners.
        top: 96,
        zIndex: 2147483001,
        width: open ? 300 : "auto",
        padding: 8,
        borderRadius: 12,
        background: "rgb(20 20 20 / 0.92)",
        color: "#e5e5e5",
        font: "11px/1.4 ui-monospace, monospace",
      }}
    >
      <button type="button" onClick={() => setOpen(!open)} style={{ fontWeight: 700 }}>
        PROTOTYPE stack navigator {open ? "▾" : "▸"}
      </button>
      {open ? (
        <>
          <label style={{ display: "block", marginTop: 6 }}>
            back gesture progress (stand-in for Android predictive back)
            <input
              type="range"
              min={0}
              max={1}
              step={0.001}
              value={gesture.progress}
              style={{ width: "100%" }}
              onChange={(event) => {
                backGesture.begin();
                backGesture.update(Number(event.currentTarget.value));
              }}
              onPointerUp={() => backGesture.end(backGesture.getState().progress > 0.5)}
            />
          </label>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, margin: "4px 0" }}>
            <PanelButton
              onClick={() => {
                backGesture.begin();
                backGesture.update(0.5);
              }}
            >
              hold 50%
            </PanelButton>
            <PanelButton onClick={() => backGesture.end(true)}>commit</PanelButton>
            <PanelButton onClick={() => backGesture.end(false)}>cancel</PanelButton>
            <PanelButton onClick={() => coordinator.realHistory.back()}>history.back()</PanelButton>
          </div>
          <div style={{ display: "flex", gap: 6, margin: "4px 0" }}>
            <PanelButton
              onClick={() =>
                presenter.setSettings({ style: state.settings.style === "ios" ? "android" : "ios" })
              }
            >
              style: {state.settings.style}
            </PanelButton>
            <PanelButton
              onClick={() =>
                presenter.setSettings({
                  below: state.settings.below === "hidden" ? "warm" : "hidden",
                })
              }
            >
              below: {state.settings.below}
            </PanelButton>
          </div>
          <pre
            data-prototype-state
            style={{ margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-all" }}
          >
            {[
              `gesture target ${gesture.target ?? "—"}  progress ${gesture.progress.toFixed(2)}`,
              `stack phase ${state.phase}`,
              `reveal ${state.revealMs ?? "—"}ms  push wait ${state.pushWaitMs ?? "—"}ms  stall ${state.mainThreadStallMs ?? "—"}ms`,
              describe("top    ", stack.top),
              describe("below  ", stack.below),
              describe("leaving", stack.leaving),
              "",
              ...stack.log,
            ].join("\n")}
          </pre>
        </>
      ) : null}
    </div>
  );
}

function PanelButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{ padding: "2px 6px", borderRadius: 6, background: "#404040" }}
    >
      {children}
    </button>
  );
}
