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

## Not tested yet

This package has no automated tests. The stack it drives is tested in `@trizum/router`; the motion
has only been checked by hand and in a headless browser.
