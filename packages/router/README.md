# @trizum/router

A fork of [speedy-router](https://github.com/anonrig/router), which is a from-scratch
implementation of the [TanStack Router](https://github.com/TanStack/router) API. trizum owns this
copy so the router can serve a stack of screens directly: the stack navigator in the PWA keeps the
previous screen alive under the current one, which a single-location router does not support on
its own.

## Packages

| Package                  | Directory                                      | What it is                                                  |
| ------------------------ | ---------------------------------------------- | ----------------------------------------------------------- |
| `@trizum/router`         | this directory                                 | React bindings: `RouterProvider`, `Link`, hooks             |
| `@trizum/router-core`    | [`packages/router-core`](../router-core)       | Matcher, navigation, loaders, search params                 |
| `@trizum/router-history` | [`packages/router-history`](../router-history) | Browser, hash and memory history                            |
| `@trizum/router-plugin`  | [`packages/router-plugin`](../router-plugin)   | Route tree generator and Vite plugin                        |
| `@trizum/router-dev`     | [`packages/router-dev`](../router-dev)         | Build script, test setup and the TanStack conformance suite |

## The stack

`@trizum/router/stack` turns the router into a stack of screens:

- `createStack({ history, createRouter })` maps one history onto a stack of entries. Each entry has
  its own router, frozen at the location the screen was left at, so the screen below stays alive
  with its state and scroll. A route's `presentation` decides whether it opens as a screen or as a
  modal over the one below.
- `StackProvider` renders it, in place of `RouterProvider`. Without a `driver`, screens swap at once.
- `StackDriver` is the interface an animation layer implements: it receives each screen's elements
  and tells the stack when a transition has finished. `@trizum/stack-motion` is the one trizum uses.
- `useBackTarget` registers something open inside a screen that a back gesture should close first.
- `useStackPresentation` tells a component how its screen is presented.
- A screen opened with no history behind it, as after a deep link, gets the `parent` its route
  declares mounted underneath. Back and the back gesture lead onto it, one parent at a time, until
  a route without a parent: there `stack.canGoBack()` is false and Back leaves the app.

## Working on it

Run these from [`packages/router-dev`](../router-dev), which builds and tests all four packages.

| Task                       | Command                |
| -------------------------- | ---------------------- |
| Build all four packages    | `vp run build`         |
| The fork's own tests       | `vp run test`          |
| TanStack conformance tests | `vp run test:tanstack` |
| Type tests                 | `vp run test:types`    |

After rebuilding, run `vp install` from the repository root before starting the PWA: pnpm copies
workspace packages into `node_modules`, so consumers otherwise keep the previous build.

The conformance tests are TanStack Router's own tests, run against this implementation. They are the
safety net for any change to the navigation core, and they are not part of the repository's
`vp run test`.

These five packages follow the repository's formatting and lint rules, with two gaps left to close:
lint skips the conformance tests, which do not type-check against this implementation yet, and the
rules in `routerForkPendingRules` in the root `vite.config.ts` are off for the fork until its
findings are fixed.

## What differs from upstream

- The route scanner skips directories that start with `-`, as TanStack Router does.
- Navigation lifecycle events are typed (`NavigationEvents`).
- `resetWindowScroll` router option: lets a host decide which mounted router may scroll the window.
- `router.dispose()`: releases a router that a host no longer renders.
- A pop between two browser entries that share one router index no longer cancels a pending
  push or replace. The PWA's sheet guard depends on this.
- `presentation` route option, read with `router.getPresentation(path)`: how a stack of screens
  shows a route.
- `parent` route option, read with `router.getParent(location)`: the screen Back leads to when no
  history is behind a location. `router.back()` replaces the location with it, and a stack mounts
  it underneath so a back gesture can reveal it.
- Server rendering is removed: the server loader, hydration, streaming, the request handler and the
  `Scripts` and `ScriptOnce` components. The conformance tests for them are removed as well. Some
  `isServer` branches remain in the core as dead code.

## Origin and license

Forked at commit `f5e7e36c1434bc2f36838d689df2c4b2d2693117`. speedy-router is MIT licensed, by Yagiz
Nizipli; TanStack Router is MIT licensed, by Tanner Linsley. See [LICENSE](./LICENSE) and
[NOTICE](../router-dev/NOTICE).
