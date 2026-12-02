# PROTOTYPE: stack navigator (throwaway)

**Question:** can we keep the previous screen alive under the current one, so a
back gesture (Android predictive back, an iOS edge swipe) can peek it, without
replacing TanStack Router?

**Approach under test:** one router instance per history entry, each pinned to a
frozen location, layered by a small coordinator that owns the real browser
history. The screen below the top one stays mounted in a hidden `<Activity>`.

## Run it

```sh
CI=1 vp run dev
```

Open <http://localhost:5173/?stackProto=1> to turn it on (stored in
`localStorage`), `?stackProto=0` to turn it off. With it off the app runs the
normal single router.

In the native wrappers the prototype is on by default on this branch, so a
store test build exercises it.

The motion style follows the platform:

- **iOS and web:** screens slide in from the right and back out, over a
  parallaxed screen underneath.
- **Android gesture:** the grabbed screen shrinks with rounded corners, then
  fades away in place. It leans away from whichever edge the swipe started on,
  since Android offers the gesture on both. The shrink is eased
  (`GRAB_EAGERNESS`) so the start of the swipe moves it about four times as far
  as a linear mapping would, without a hard stop later.
- **Android push and pop from a tap:** the screen fades and scales in on top,
  on a quicker spring than the iOS slide. Nothing slides in from the side.

Navigate party list → party → expense, then:

- drag from the left screen edge (stand-in for an iOS edge pan), or
- use the slider in the debug panel (stand-in for Android predictive back
  progress), or
- call `__PROTOTYPE_stack.backGesture.begin() / .update(0..1) / .end(commit)`,
  which is the interface a native gesture source would call.

The panel shows the stack, each screen's saved scroll offset, how long the
screen below took to appear (`reveal`), how long the last push waited for its
screen, and the main-thread stall during the last animation.

## Findings so far

Measured in headless Chromium at 390x844, dev build.

- Several router instances share the generated route tree; no route file changed.
- A screen left behind keeps its DOM, local state and scroll offset, for both
  window-scrolling screens and screens with their own scroll container.
- Peek reveal: 4–39 ms from gesture start to the screen below being painted.
- App-level pieces that lived in the root route (`AdvertisingController`,
  `AppRecoveryDialog`) and `InnerWrap` must mount once above the stack:
  `StackAppShell.tsx`.
- Nothing may hold "the router". Code outside a screen asks for the router of
  the top entry (`getActiveRouter` in `main.tsx`); page views follow the top
  entry because a pop to a kept-alive screen resolves nothing.
- A screen that is not on top can still navigate. Policy: it retargets its own
  entry (push and replace alike) and the browser URL is corrected when that
  entry becomes the top one.
- TanStack Router scrolls the window to the top after each resolved render.
  Only the top screen may do that; the prototype guards it by overriding the
  private `router._scroll.n`. A real build needs a supported hook or a patch.
- Self-running animations are Web Animations on transform and opacity, and a
  push waits up to 120 ms for the new screen before sliding in. Push stall went
  from 117–167 ms of visible jank to a 17–33 ms main-thread stall the
  compositor hides.
- After a reload the screen below is rebuilt from `sessionStorage` and loaded
  ahead of time, so it is ready when peeked. Its scroll offset is lost.

### Modals

A route-driven modal such as the sign-in dialog (`/settings/cloud-sync`) is a
second kind of stack entry. A route opts in with
`staticData: { presentation: "modal", background: "/" }`.

- The entry under a modal stays in place, visible and inert. Nothing slides.
- The back gesture closes the modal in place (fade and shrink with progress).
  There is nothing to peek: what is under it never left.
- Opened directly, a modal has nothing under it, so the coordinator mounts its
  declared `background` as a backdrop. Closing the modal hands the history
  entry to that backdrop, which stays mounted.
- Every entry owns an overlay layer, and React Aria's `UNSAFE_PortalProvider`
  portals that entry's modals, menus and popovers into it instead of `<body>`.
  They then move, hide and stack with the entry that owns them.
- The prototype keeps the route under the `_home` layout and makes the layout
  render only its outlet for a modal entry. A real build moves the route out.
- A dialog that is a modal entry leaves its enter and exit motion to the stack
  (`StackPresentationContext`); closing it is a plain history back.
- The window scroll belongs to the topmost screen, not to a modal over it. A
  router also re-renders its unchanged location after it pushes a new entry,
  and that must not reset the scroll of the screen it belongs to.
- While a modal is open, the screen under the modal's base stays mounted too,
  so it keeps its state for the peek that follows closing the modal.
- A dialog marks its parts with `data-stack-modal-backdrop` and
  `data-stack-modal-panel`. The backdrop fades by itself and the panel scales.
  Fading the whole entry instead makes a blurred backdrop pop in at the end,
  because an ancestor with opacity below 1 leaves it nothing to blur.
- Not done: a modal opened over another modal.

### Overlays in the URL of the same screen

The calculator, the media gallery and the QR scanner push a history entry that
only changes the search params. Such a push stays inside the entry: one entry
spans several history positions and its own router handles the change
(`isSameScreen` in `main.tsx`, currently "same pathname"). Back closes the
overlay in place, and the stack does not peek while one is open.

### One back gesture for everything

`backGesture.ts` is the single entry point (`begin` / `update` / `end`), and
whatever is on top answers it:

1. an open `ModalSheet` is dragged down and closes on commit; a locked sheet
   only gives a little and stays;
2. an overlay kept in the screen's URL moves with the gesture and closes
   through a history back: the calculator slides down, the media gallery and
   the QR scanner fade and shrink (`backGestureTargets.tsx`);
3. otherwise the stack peeks the screen below, or closes the modal entry;
4. with nothing to animate, a committed gesture is a plain history back.

Motion follows the `gestures` skill:

- **Track:** while the finger is down, progress maps 1:1 to inline transforms.
  No easing, no React state per move.
- **Release:** a critically damped spring seeded with the release velocity
  finishes the motion, so a fling leaves faster than a slow let-go. No bounce:
  a full-screen page that overshoots shows a gap. Snap-back is quicker than
  commit. A push or pop started by a tap uses the same spring from rest.
- **Compositor:** each spring is sampled into Web Animation keyframes, so it
  keeps running while a new screen mounts on the main thread.
- **Interruptible:** a screen that is still settling, or still sliding in from
  a push, can be caught where it is and the gesture continues from there.
  Sheets and the in-screen overlays can be caught mid-settle the same way.
- **Not catchable:** a pop that is already under way, and a commit waiting for
  its history entry. A gesture arriving then is queued: the stack jumps to its
  end state and the gesture starts from there, with whatever arrived meanwhile.
- **Reduced motion:** the outcome stays, the fling goes: a short even settle.

Sheets take part through an optional second argument to
`ModalSheetNavigation.register`. `ModalSheet` and the calculator sheet mount
into their screen's overlay layer (the sheet library's `mountPoint`), so they
hide and move with the screen that owns them. A sheet that is already open on
a screen's very first render still lands in `<body>`.

Verified in the browser: sheets and the calculator. The gallery and the
scanner use the same hook but were not exercised (no photos in the seed, no
camera in a headless browser).

- Effects that assume they run once per mount break under keep-alive: a hidden
  `<Activity>` cleans effects up and re-runs them when shown again.
  `AnimatedTabs` reset its pager to the tab it was first mounted with, which
  selected that tab again on return to the screen. Any "initialise on mount"
  effect in a screen has to use current values.

Still open: real devices (touch, WKWebView, Android WebView), sheets and the
sheet guard under the stack, a production build, and router instances that are
never disposed.

## On devices

Android (verified on an Android 16 emulator):

- `PredictiveBackPlugin.java` in the mobile wrapper forwards the system back
  gesture (start, progress, cancel, commit) and `nativeBackGesture.ts` feeds it
  into `backGesture`. The manifest opts in with `enableOnBackInvokedCallback`.
- The plugin replaces the App plugin's commit-only back handler while the
  prototype is on.
- When Back would leave the app the plugin is disabled, so the system takes the
  gesture and plays its back-to-home preview.

iOS (verified on an iOS 26 simulator): no native code. The edge swipe is the JS
strip in `StackHost.tsx`, which works inside the web view.

Running it:

```sh
# dev server with the prototype on for every client
CI=1 VITE_STACK_PROTOTYPE=true vp run dev

# iOS simulator: localhost reaches the host directly
cd packages/mobile && DEV_MODE=true DEV_URL=http://localhost:5173 vp exec cap sync ios

# Android emulator: serve the app from localhost on the device, because
# `crypto.randomUUID` (used by sheet navigation) needs a secure context and
# http://10.0.2.2 is not one
adb reverse tcp:5173 tcp:5173
cd packages/mobile && DEV_MODE=true DEV_URL=http://localhost:5173 vp exec cap sync android
```

The dev server listens on IPv6 localhost only. If `adb reverse` cannot reach
it, put an IPv4 forwarder in front of it or start the server with `--host`.

## Files

- `stackCoordinator.ts`: entries, per-entry frozen histories and routers.
- `stackPresenter.ts`: gesture and transition driver.
- `backGesture.ts`: routes a back gesture to the open sheet, overlay or stack.
- `backGestureTargets.tsx`: lets URL-driven overlays answer the gesture.
- `nativeBackGesture.ts`: Android system back gesture as a gesture source.
- `StackHost.tsx`: screen layout, edge swipe, debug panel.
- `StackAppShell.tsx`: app-level pieces mounted once above the stack.
- Wiring: the `stackProto` branch in `src/main.tsx`.

Nothing here is production code: no tests, no reduced-motion handling, no
native gesture source.
