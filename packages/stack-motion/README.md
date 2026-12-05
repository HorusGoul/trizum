# @trizum/stack-motion

Animates a [`@trizum/router`](../router) stack. The router decides which screens are on the stack and
when that changes; this package decides how the change looks.

## What is in it

| Export                                          | What it does                                                                                                                                              |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createStackPresenter(stack, { style, debug })` | The stack driver. Plays push and pop transitions and follows a back gesture: a slide on iOS, a shrink on Android. Pass it to `StackProvider` as `driver`. |
| `createBackGesture(...)`                        | The one place a back gesture enters the app. Routes it to an open sheet, then to an overlay registered with `useBackTarget`, then to the stack.           |
| `EdgeSwipe`                                     | A strip on the left edge that starts the back gesture from a drag, for platforms without a system gesture.                                                |
| `useFadeOutBackGesture(isOpen, ref)`            | Registers a full-screen overlay as a back target that fades and shrinks with the gesture.                                                                 |

## How it moves

While the finger is down, progress maps 1:1 to inline transforms, with no easing. On release, a
spring seeded with the release velocity finishes the motion. Springs are sampled into Web
Animations on `transform` and `opacity`, so they run on the compositor while a new screen mounts,
and a new gesture can catch one mid-flight.

## Using it

```tsx
const stack = createStack({ history, createRouter });
const presenter = createStackPresenter(stack, { style: "ios", debug: false });

<StackProvider stack={stack} driver={presenter} />;
```

The PWA wires this up, together with the gesture sources, in `packages/pwa/src/stack/AppStack.tsx`.

## How it is checked

- **Unit tests** (`src/stackPresenter.test.ts`) drive the presenter against a real
  `@trizum/router` stack, with Web Animations stubbed so the test decides when one finishes.
- **A model** (`spec/StackMotion.tla`, checked with [everystate](https://github.com/mattzcarey/everystate))
  covers the order in which the presenter and the stack act: pushes, taps on Back, pops landing
  later, gestures caught mid-flight, and the stack republishing. It checks that a settled stack
  has nothing left open, that a committed gesture is never left waiting for a pop that cannot
  come, and that a screen animated away is not shown again before its pop lands.

`vp run test` runs both. `spec/StackMotionBeforeFixes.cfg` runs the same model against the
presenter as it was before the model existed, and fails: it is kept as a record of what the model
found. The unit tests replay those traces against the code.

The model is about ordering only. How the motion looks and feels is checked by hand.
