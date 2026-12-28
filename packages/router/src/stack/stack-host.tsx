import {
  Activity,
  startTransition,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { AnyRouter } from "@trizum/router-core";
import { RouterProvider } from "../router-provider";
import type { StackDriver } from "./driver";
import type { Stack, StackEntry } from "./stack";
import {
  StackCoveredContext,
  StackAnimatedContext,
  StackPresentationContext,
} from "./stack-context";

const never = () => false;
const noSubscription = () => () => {};

export interface StackProviderProps<Router extends AnyRouter> {
  stack: Stack<Router>;
  /** Animates pushes, pops and back gestures. Without one, screens swap at once. */
  driver?: StackDriver<Router>;
  /** Renders one entry. Defaults to a `RouterProvider` for the entry's router. */
  renderScreen?: (entry: StackEntry<Router>) => ReactNode;
  /**
   * Wraps one screen, with access to the element its dialogs, menus and popovers should render
   * into. Portalling them there instead of into `<body>` makes them move, hide and stack with
   * their screen.
   */
  wrapScreen?: (
    screen: ReactNode,
    getOverlayLayer: () => HTMLElement | null,
    entry: StackEntry<Router>,
  ) => ReactNode;
  /** Class of the opaque background every screen gets, so the one below never shows through. */
  backgroundClassName?: string;
}

/**
 * Renders the stack: the top screen, the screen below it kept alive, and whatever is animating
 * out. It takes the place of `RouterProvider` in an app that navigates as a stack of screens.
 */
export function StackProvider<Router extends AnyRouter>({
  stack,
  driver,
  renderScreen = (entry) => <RouterProvider router={entry.router} />,
  wrapScreen = (screen) => screen,
  backgroundClassName,
}: StackProviderProps<Router>) {
  const snapshot = useSyncExternalStore(stack.subscribe, stack.getSnapshot);
  const subscribeDriver = driver?.subscribe ?? noSubscription;
  const moving = useSyncExternalStore(subscribeDriver, driver?.isMoving ?? never);
  const revealsBelow = useSyncExternalStore(subscribeDriver, driver?.revealsBelow ?? never);
  const keepsBelowWarm = useSyncExternalStore(subscribeDriver, driver?.keepsBelowWarm ?? never);

  useLayoutEffect(() => {
    if (driver) {
      driver.sync();

      return;
    }

    // Nothing animates, so every transition is over as soon as it is rendered.
    if (snapshot.transition || snapshot.leaving) stack.finishTransition();
  }, [driver, stack, snapshot]);

  useLayoutEffect(() => {
    const previous = history.scrollRestoration;
    history.scrollRestoration = "manual";

    const onScroll = () => {
      if (!driver?.isMoving()) stack.saveScroll(window.scrollY);
    };

    window.addEventListener("scroll", onScroll, { passive: true });

    return () => {
      window.removeEventListener("scroll", onScroll);
      history.scrollRestoration = previous;
    };
  }, [stack, driver]);

  const showBelow = revealsBelow || snapshot.transition === "push";

  // Sorted by creation so a screen never moves in the DOM when its role changes:
  // moving a node would reset the scroll offsets inside it.
  const screens = [snapshot.kept, snapshot.below, snapshot.top, snapshot.leaving]
    .filter((entry) => entry !== undefined)
    .filter((entry, index, all) => all.indexOf(entry) === index)
    .sort((a, b) => a.id - b.id);

  return (
    <>
      {/* The fixed boxes ignore input so an empty one never blocks what is under it; their content takes it. */}
      <style>
        {"[data-stack-layer] > *, [data-stack-overlay-content] > * { pointer-events: auto; }"}
      </style>
      {screens.map((entry) => (
        <Screen
          key={entry.id}
          entry={entry}
          placement={
            entry === snapshot.base ? "flow" : entry.presentation === "modal" ? "overlay" : "parked"
          }
          zIndex={
            entry === snapshot.leaving
              ? 4
              : entry === snapshot.base
                ? 2
                : entry === snapshot.top
                  ? 3
                  : 0
          }
          visible={
            entry === snapshot.base ||
            entry === snapshot.top ||
            entry === snapshot.leaving ||
            (entry === snapshot.below && showBelow)
          }
          warm={entry === snapshot.below && keepsBelowWarm}
          covered={entry !== snapshot.top}
          arriving={
            driver !== undefined &&
            snapshot.transition === "push" &&
            entry === snapshot.top &&
            entry.presentation !== "modal"
          }
          moving={moving}
          driver={driver}
          wrapScreen={wrapScreen}
          backgroundClassName={backgroundClassName}
        >
          {renderScreen(entry)}
        </Screen>
      ))}
      {driver?.render?.(snapshot)}
    </>
  );
}

/**
 * One entry of the stack, in one of three placements:
 * - `flow`: the topmost screen. It stays in normal document flow so the app keeps scrolling
 *   the window.
 * - `parked`: a screen under it, in a fixed viewport-sized box scrolled to the offset it had
 *   when it was left.
 * - `overlay`: a modal entry. It renders over the flow screen and has no background of its own.
 *
 * Every entry also owns an overlay layer for its dialogs, menus and popovers.
 */
function Screen<Router extends AnyRouter>({
  entry,
  placement,
  zIndex,
  visible,
  warm,
  covered,
  arriving,
  moving,
  driver,
  wrapScreen,
  backgroundClassName,
  children,
}: {
  entry: StackEntry<Router>;
  placement: "flow" | "parked" | "overlay";
  zIndex: number;
  visible: boolean;
  warm: boolean;
  /** Another screen is on top of this one, or it is on its way out: it must not take input or focus. */
  covered: boolean;
  /** The screen is being pushed and a driver is sliding it in. Not a modal: that waits for its dialog. */
  arriving: boolean;
  /** A gesture or transition is in progress. */
  moving: boolean;
  driver: StackDriver<Router> | undefined;
  wrapScreen: NonNullable<StackProviderProps<Router>["wrapScreen"]>;
  backgroundClassName: string | undefined;
  children: ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const background = useRef<HTMLDivElement>(null);
  const getOverlayLayer = () => layer.current;
  const parked = placement === "parked";

  // A screen that is pushed starts moving in before it has content: it mounts as an empty
  // box, which costs nothing, and its content renders as a transition while the driver is
  // already animating it. Rendering the content first would hold the tap for as long as
  // the screen takes to render. Decided once, when the screen mounts.
  const [hasContent, setHasContent] = useState(!arriving);

  useEffect(() => {
    if (!hasContent) startTransition(() => setHasContent(true));
  }, [hasContent]);

  useLayoutEffect(() => {
    if (placement === "flow") window.scrollTo(0, entry.scrollY);
  }, [placement, entry]);

  useLayoutEffect(() => {
    if (!parked || !visible || !scroller.current) return;

    scroller.current.scrollTop = entry.scrollY;
    driver?.markRevealed();
  }, [parked, visible, entry, driver]);

  // In flow the screen's box is one viewport tall and its content overflows it, so a
  // background on the box stops there. Idle, the page background fills in. While screens move
  // over each other it must reach the end of the content, or the screen underneath shows
  // through the lower part of a scrolled page.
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
      <StackAnimatedContext value={driver !== undefined}>
        <StackPresentationContext value={entry.presentation}>
          <div
            ref={(element) => {
              driver?.register(entry.id, "screen", element);

              return () => driver?.register(entry.id, "screen", null);
            }}
            data-stack-screen={`${entry.id}:${placement}`}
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
                className={backgroundClassName}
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
              data-stack-overlay-content={placement === "overlay" ? "" : undefined}
              style={
                parked ? { position: "absolute", inset: 0, overflow: "hidden" } : { height: "100%" }
              }
            >
              {hasContent ? (
                <WrappedScreen wrap={wrapScreen} getOverlayLayer={getOverlayLayer} entry={entry}>
                  <StackCoveredContext value={covered}>{children}</StackCoveredContext>
                </WrappedScreen>
              ) : null}
            </div>
          </div>
        </StackPresentationContext>
      </StackAnimatedContext>
      <div
        ref={(element) => {
          layer.current = element;
          driver?.register(entry.id, "layer", element);

          return () => driver?.register(entry.id, "layer", null);
        }}
        data-stack-layer={entry.id}
        inert={covered || undefined}
        style={fixed}
      />
    </Activity>
  );
}

/** A component, so the wrapper receives the layer getter as a prop and not during render. */
function WrappedScreen<Router extends AnyRouter>({
  wrap,
  getOverlayLayer,
  entry,
  children,
}: {
  wrap: NonNullable<StackProviderProps<Router>["wrapScreen"]>;
  getOverlayLayer: () => HTMLElement | null;
  entry: StackEntry<Router>;
  children: ReactNode;
}) {
  return wrap(children, getOverlayLayer, entry);
}
