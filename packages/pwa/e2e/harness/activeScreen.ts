import type {} from "../../src/lib/testing/browserHarnessApi.ts";
import { expect, type Locator, type Page } from "@playwright/test";

export type ExpectedPath = string | RegExp | ((url: URL) => boolean);

export interface NavigationCompleteOptions {
  /** Optional heading expected inside the active screen once navigation settles. */
  heading?: string | RegExp;
  /** Optional locator expected to be visible once navigation settles. */
  ready?: Locator;
  /** Optional timeout in milliseconds for URL, stack, and readiness checks. */
  timeout?: number;
}

export interface SaveAndNavigationCompleteOptions extends NavigationCompleteOptions {
  /** Expected destination route after the save completes. */
  expectedPath: ExpectedPath;
  /** Optional Sonner toast text expected from the save confirmation. */
  toastText?: string | RegExp;
}

export function activeScreen(page: Page): Locator {
  return page.locator('[data-stack-screen]:not([inert], [data-stack-screen$=":parked"])');
}

/**
 * React Aria and mobile sheets portal into the current layer. Desktop calculators
 * portal directly to body. Filter the role itself and its ancestors so neither
 * retained layers nor a menu animating out beside its replacement can match.
 */
export function activeOverlay(
  page: Page,
  role: "dialog" | "menu" | "listbox" | "application",
  name?: string | RegExp,
): Locator {
  return page
    .getByRole(role, { name })
    .and(
      page.locator(
        ':not([inert], [inert] *, [data-stack-screen$=":parked"] *, [data-exiting], [data-exiting] *)',
      ),
    );
}

export function activeDialog(page: Page, name?: string | RegExp): Locator {
  return activeOverlay(page, "dialog", name);
}

export function activeMenu(page: Page, name?: string | RegExp): Locator {
  return activeOverlay(page, "menu", name);
}

export function activeToast(
  page: Page,
  text: string | RegExp,
  options?: { exact?: boolean },
): Locator {
  return page.locator("[data-sonner-toaster]").getByText(text, options);
}

/** Match the router, the rendered layer and the top screen in the same observation. */
export async function waitForStackSettled(
  page: Page,
  timeout?: number,
  expectedPath?: ExpectedPath,
) {
  await expect
    .poll(
      async () => {
        const snapshot = await page.evaluate(() => {
          const stack = window.__internal_getStackState?.();

          if (!stack) return { error: "Missing VITE_E2E_HARNESS stack hook" };

          // A route loader can still redirect after the stack animation ends.
          if (stack.isLoading) return { error: "Top route is still loading" };

          const screens = document.querySelectorAll(
            '[data-stack-screen]:not([inert], [data-stack-screen$=":parked"])',
          );

          const layers = document.querySelectorAll("[data-stack-layer]:not([inert])");
          const top = document.querySelector(`[data-stack-screen^="${stack.topId}:"]`);
          const layer = layers[0];

          // React Aria can make even the top screen inert while its modal is open.
          const covered =
            screens.length === 0 &&
            top?.hasAttribute("inert") &&
            layer?.querySelector(
              "[role]:not([inert], [inert] *, [data-exiting], [data-exiting] *)",
            );

          return {
            href: location.href,
            onRoute: stack.topPathname === location.pathname,
            transitioning: stack.isTransitioning,
            topLayer:
              layers.length === 1 &&
              layer?.getAttribute("data-stack-layer") === String(stack.topId),
            topScreen: (screens.length === 1 && screens[0] === top) || Boolean(covered),
          };
        });

        if ("error" in snapshot) return snapshot.error;

        const { href, ...state } = snapshot;

        if (expectedPath !== undefined && !matchesExpectedPath(new URL(href), expectedPath)) {
          return { ...state, expectedPath: String(expectedPath), unexpectedURL: href };
        }

        return state;
      },
      { timeout, message: "Expected the rendered screen and layer to match the settled router" },
    )
    .toEqual({ onRoute: true, transitioning: false, topLayer: true, topScreen: true });
}

function matchesExpectedPath(url: URL, expectedPath: ExpectedPath): boolean {
  if (expectedPath instanceof RegExp) {
    return (
      expectedPath.test(url.href) || expectedPath.test(`${url.pathname}${url.search}${url.hash}`)
    );
  }

  if (expectedPath instanceof Function) {
    return expectedPath(url);
  }

  const target = new URL(expectedPath, url.origin);

  if (url.pathname !== target.pathname) {
    return false;
  }

  for (const [key, value] of target.searchParams.entries()) {
    if (url.searchParams.get(key) !== value) {
      return false;
    }
  }

  if (target.hash && url.hash !== target.hash) {
    return false;
  }

  return true;
}

/**
 * Wait deterministically for navigation to reach `expectedPath`, the stack transition to settle
 * on the matching entry, and optional screen readiness checks to pass.
 */
export async function waitForNavigationComplete(
  page: Page,
  expectedPath: ExpectedPath,
  options?: NavigationCompleteOptions,
) {
  await waitForStackSettled(page, options?.timeout, expectedPath);

  if (options?.heading !== undefined) {
    await expect(activeScreen(page).getByRole("heading", { name: options.heading })).toBeVisible({
      timeout: options.timeout,
    });
  }

  if (options?.ready !== undefined) {
    await expect(options.ready).toBeVisible({
      timeout: options.timeout,
    });
  }

  // A loader can redirect while a heading or control is still pending.
  if (options?.heading !== undefined || options?.ready !== undefined) {
    await waitForStackSettled(page, options.timeout, expectedPath);
  }
}

/** For controls with a known destination, make the next interaction wait for that route. */
export async function clickAndWaitForNavigation(
  control: Locator,
  expectedPath: ExpectedPath,
  options?: NavigationCompleteOptions,
) {
  await control.click();
  await waitForNavigationComplete(control.page(), expectedPath, options);
}

/**
 * Handle save flows that show a confirmation toast before finishing back-navigation:
 * verify the toast if requested, then wait for URL, stack settle, and active-screen readiness.
 */
export async function expectSaveAndNavigationComplete(
  page: Page,
  { expectedPath, toastText, heading, ready, timeout }: SaveAndNavigationCompleteOptions,
) {
  if (toastText !== undefined) {
    await expect(activeToast(page, toastText)).toBeVisible({ timeout });
  }

  await waitForNavigationComplete(page, expectedPath, { heading, ready, timeout });
}

/** Read worker state without opening documents or starting a recalculation. */
export async function waitForAppWorkerReady(page: Page, timeout = 15_000) {
  await expect
    .poll(() => page.evaluate(() => window.__internal_getBalanceDocumentStates?.()), {
      timeout,
      message: "Expected the app worker to initialize before reading balances",
    })
    .toMatchObject({ initialWorkerStatus: "ready" });
}
