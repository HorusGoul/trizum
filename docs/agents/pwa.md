# PWA conventions

Read this when changing application UI or client state. Start with the
[PWA README](../../packages/pwa/README.md) for the package map and generated-file
commands.

## React and state

- Prefer React patterns over non-React alternatives.
- Do not add `useMemo`, `memo`, or `useCallback` by default.
- Use Automerge for persisted or shared collaborative state; use normal React
  state for local UI state.

## Screens and Back navigation

The app navigates as a stack of screens, built into [`@trizum/router`](../../packages/router/README.md#the-stack).
Each screen has its own router, and the screen below stays mounted and hidden, with its state and
scroll. In the native apps [`@trizum/stack-motion`](../../packages/stack-motion/README.md) animates
the stack and follows the back gesture; in a browser screens swap at once.

- Every route except the home screen declares a `parent`: the screen Back leads to when no history
  is behind it, as after a deep link or a launch straight into it. Use `parentAt` or the helpers in
  [`routeParents.ts`](../../packages/pwa/src/lib/routeParents.ts), which check the path exists.
- Go back with `router.back()`, `useBackNavigation()` or `BackButton`. Do not add a per-screen
  fallback destination: the route's `parent` is the fallback.
- Anything a screen shares with every other screen (ads, recovery dialog, page tracking) belongs in
  [`StackAppShell`](../../packages/pwa/src/stack/StackAppShell.tsx), not in the root route, which
  mounts once per screen.
- A screen is not unmounted when another opens over it. Do not rely on unmount to stop work that
  should stop when the user leaves.
- An overlay kept in the URL of its screen (calculator, gallery, scanner) keeps the same pathname,
  so it stays inside the screen. Register it with `useBackTarget` so a back gesture closes it first.
- `VITE_STACK_MOTION=true` on the dev server animates the stack in a desktop browser and shows the
  stack debug panel.

## Sheets and Back navigation

Use `ModalSheet` from `@trizum/ui/ModalSheet` for local modal sheets, with
controlled `isOpen` and `onOpenChange`. The app's `PwaUIProvider` connects these
automatically to [sheet navigation](../../packages/pwa/src/lib/sheetNavigation.ts).
Browser and Android Back dismiss the top open sheet before changing routes;
`isDismissable={false}` consumes Back while the sheet is locked. Normal close
and unmount release registration. At the first app entry, where browser Back
would leave the document, the adapter uses a temporary same-URL guard and consumes
it on close; it adds no residual Back step. Initialization recovers and consumes
a guard left by a document reload. SPA entries use the router blocker. Keep
feature state and discard/accept behavior in the sheet's existing callbacks.

Sheets already represented by route/search state, such as the calculator,
keep their route-driven navigation. Avoid per-feature `popstate` listeners or
manual browser history entries for shared modal sheets.

## Copy and appearance

- User-facing strings must use Lingui. Run `vp run lingui:extract` from the
  workspace root when user-facing copy changes.
- Follow the [locale guide](../../packages/pwa/locale/AGENTS.md) when changing
  translations.
- Follow the [design language](./design-language.md): neutral surfaces with
  explicit `dark:` variants, sparing `accent`, no borders, and large radii.

## Links to other apps

Payment, mail and chat apps can show a `+` in a link as a literal plus. Encode
values with `encodeURIComponent`, which writes spaces as `%20`. Do not put the text of
`URLSearchParams` in these links, since it writes spaces as `+`. Assert the full link
text in a test: reading it back through `URL` hides the difference.

## Show UI changes

Tests do not show the user what changed. After a change that can be seen, include
an image of the changed state in your final message as `![Name](/absolute/path.png)`.
Look at the image yourself first.

- **A screen in the [gallery list](../../packages/pwa/e2e/review/screens.ts):** run
  `vp run --filter @trizum/pwa review:capture --grep <screen id>`. Dark and light
  images land in `packages/pwa/visual-review/`.
- **Any other state**, such as offline or a menu: add
  `await page.screenshot({ path: "visual-review/<name>.png" })` where a browser test
  reaches that state, run that test, then remove the line.
- **Motion:** show a frame from the middle of the transition, or a recording.

If you could not capture it, say so and why.

## Browser support

- The supported browsers are the `browserslist` field in
  `packages/pwa/package.json`. The build reads it, so change support there.
- The production build compiles syntax down to those browsers and adds core-js
  polyfills for the JavaScript built-ins they lack, such as `Error.isError`,
  including in dependencies and the app worker.
- `Intl` APIs (such as `Intl.Segmenter`), browser APIs, and CSS features (DOM,
  `navigator`, View Transitions) get no polyfill. Check [MDN compatibility data](https://developer.mozilla.org/) against
  the supported browsers and feature-detect anything newer.

## Motion and interaction design

Use [emilkowalski/skills](https://github.com/emilkowalski/skills) as the single
source for visual-design and animation skills installed in this repository.
Do not install competing visual-design or motion-guidance skills from other
sources. Use the project-local copies in `.agents/skills`.

Keep engineering and library-specific skills, such as React composition,
React performance, and React Aria accessibility, for their technical scope.
Repository coding, accessibility, and validation requirements still apply.

Choose the skill for the task:

- `gestures`: dragging, resistance, velocity, and interruptible releases.
- `animate`: purpose, timing, easing, and reduced-motion variants.
- `animation-performance`: first-open jank, frame budgets, paint, and compositing.
- `mobile-native`: touch behavior, hit targets, and mobile interaction details.
- `choreograph`: coordinating multiple animated elements.
- `emil-design-eng`, `apple-design`, and `review-animations`: broader design
  decisions and motion review. These installed skills also come from Emil's repo.
