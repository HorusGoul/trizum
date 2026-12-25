import type { Page } from "@playwright/test";
import {
  activeDialog,
  activeMenu,
  activeScreen,
  activeToast,
  waitForNavigationComplete,
} from "./harness/activeScreen";
import { enterCalculatorValue } from "./harness/calculator";
import { createImbalancedPartyFixture, defaultParticipants } from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";
import { ExpenseDetailPage } from "./pages/expense-detail.page";
import { ExpenseEditorPage } from "./pages/expense-editor.page";
import { PartyPage } from "./pages/party.page";

const compactTop = Math.round(720 * 0.35);

test.use({ hasTouch: true, viewport: { width: 390, height: 720 }, reducedMotion: "no-preference" });

test.beforeEach(async ({ harness, page }) => {
  // Motion captures requestAnimationFrame when the app loads.
  await page.clock.install();
  const fixture = createImbalancedPartyFixture();
  const expense = fixture.expenses[0];

  for (let index = 1; index <= 30; index++) {
    const id = `friend-${index}`;
    Object.assign(fixture.party.participants, { [id]: { id, name: `Friend ${index}` } });
    Object.assign(expense.shares, { [id]: { type: "divide", value: 1 } });
  }

  const { partyId } = await harness.seedJoinedParty({
    fixture,
    memberParticipantId: defaultParticipants.blair.id,
  });

  await harness.navigate(`/party/${partyId}`);
  await new PartyPage(page).openExpenseInLog(expense.name);
  const detail = new ExpenseDetailPage(page);
  await detail.openEdit();
  const editor = new ExpenseEditorPage(page);
  await editor.expectEditLoaded(partyId, expense.name);
  await enterCalculatorValue(page.getByLabel("Amount", { exact: true }), "165");
  await editor.save();

  await expect(page.getByRole("button", { name: /Edited .* by Blair/ })).toBeVisible();
});

function timelineScroller(dialog: Element) {
  let scroller = dialog.parentElement;

  while (scroller && getComputedStyle(scroller).overflowY !== "auto") {
    scroller = scroller.parentElement;
  }

  if (!scroller) throw new Error("Expected a scrollable timeline");

  return scroller;
}

async function openHistory(page: Page) {
  const history = page.getByRole("button", { name: /Edited .* by Blair/ });
  // The confirmation sits above the sticky Edit action, over the history row.
  await expect(activeToast(page, "Expense updated")).toBeHidden({ timeout: 10_000 });
  await history.click();
  const sheet = page.getByRole("dialog", { name: "Timeline" });
  const edit = sheet.getByRole("button", { name: /edited this expense/ });
  await expect(edit).toBeVisible();
  const top = () => sheet.evaluate((dialog) => dialog.getBoundingClientRect().top);
  await expect
    .poll(() => sheet.evaluate((el) => el.getBoundingClientRect().bottom))
    .toBeCloseTo(720, 0);
  const scroller = await sheet.evaluateHandle(timelineScroller);

  // The new layout is measurable before ResizeObserver starts the spring.
  // Wait for that delivery before checking any animated position.
  const waitForLayout = () =>
    sheet.evaluate(
      (dialog) =>
        new Promise<void>((resolve) => {
          const observer = new ResizeObserver(() => {
            observer.disconnect();
            resolve();
          });

          observer.observe(dialog);
        }),
    );

  async function expandEdit() {
    await edit.click();
    await waitForLayout();
    await expect.poll(top).toBe(compactTop);
    expect(await scroller.evaluate((el) => el.scrollTop)).toBe(0);
  }

  return { history, sheet, edit, top, scroller, waitForLayout, expandEdit };
}

test("expense history animates edit details from the visible sheet edge", async ({ page }) => {
  const { sheet, edit, top, scroller, waitForLayout } = await openHistory(page);
  const initial = await top();

  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 100));

  const frames = await page.locator("[data-sheet-surface]").evaluateHandle((surface) => {
    const positions: { top: number; bottom: number }[] = [];
    let frame = requestAnimationFrame(record);

    function record() {
      const { top, bottom } = surface.getBoundingClientRect();
      positions.push({ top, bottom });
      frame = requestAnimationFrame(record);
    }

    return () => {
      cancelAnimationFrame(frame);

      return positions;
    };
  });

  // Wait for native layout before advancing the spring frame by frame.
  async function toggleEdit() {
    const before = await top();
    await edit.press("Enter");
    await waitForLayout();
    expect(await top()).toBeCloseTo(before, 0);
    await page.clock.runFor(1000);
  }

  await toggleEdit();
  await expect(sheet.getByText("Split · Friend 30")).toBeAttached();
  const compact = await top();
  expect(compact).toBeCloseTo(compactTop, 0);
  await toggleEdit();
  expect(await top()).toBeCloseTo(initial, 0);

  // Collapsing after a partial scroll must start at the visible edge,
  // even when the browser immediately clamps the scroll position to zero.
  await toggleEdit();
  await scroller.evaluate((el) => {
    el.scrollTop = 190;
  });
  await expect.poll(top).toBeCloseTo(compact - 190, 0);
  await toggleEdit();
  expect(await top()).toBeCloseTo(initial, 0);
  await page.clock.resume();
  const positions = await frames.evaluate((stop) => stop());
  expect(positions.some(({ top }) => top < initial - 1 && top > compact + 1)).toBe(true);
  expect(Math.min(...positions.map(({ bottom }) => bottom))).toBeGreaterThanOrEqual(719);
});

test("expense history expands with native scrolling and reopens compact", async ({
  page,
  browserName,
}) => {
  const { history, sheet, edit, top, scroller, expandEdit } = await openHistory(page);
  const initial = await top();
  await expandEdit();

  await test.info().attach("Timeline before scrolling", {
    body: await page.screenshot(),
    contentType: "image/png",
  });

  // Aim inside the sheet without asking the browser to scroll the row into view.
  await page.mouse.move(195, 500);

  async function wheel(delta: number) {
    await page.mouse.wheel(0, delta);

    // Headless Linux WebKit can leave the wheel movement on the compositor
    // until a paint is requested, even across multiple animation frames.
    if (browserName === "webkit") await page.screenshot();
  }

  const rowOffset = () => edit.evaluate((row) => row.getBoundingClientRect().top);
  const initialRow = await rowOffset();

  // Sample before any JS scroll handler can catch up to the native scroll.
  const firstScroll = await scroller.evaluateHandle((el) => {
    const header = el.querySelector("[data-modal-sheet-drag-handle]")!;
    const start = header.getBoundingClientRect().top;

    return {
      drift: new Promise<number>((resolve) => {
        el.addEventListener(
          "scroll",
          () => {
            resolve(start - header.getBoundingClientRect().top - el.scrollTop);
          },
          { once: true, capture: true },
        );
      }),
    };
  });

  // The header and first row must move by the actual scroll distance,
  // even when the browser delivers one wheel input over several frames.
  await wheel(100);
  await expect.poll(top).toBeLessThan(compactTop);
  expect(await firstScroll.evaluate(({ drift }) => drift)).toBeCloseTo(0, 0);

  const { distance, rowTop } = await edit.evaluate(
    (row, el) => ({ distance: el.scrollTop, rowTop: row.getBoundingClientRect().top }),
    scroller,
  );

  expect(distance).toBeGreaterThan(0);
  expect(distance).toBeLessThan(compactTop);
  expect(rowTop).toBeCloseTo(initialRow - distance, 0);
  await wheel(-2000);
  await expect.poll(top).toBeCloseTo(compactTop, 0);
  expect(await rowOffset()).toBeCloseTo(initialRow, 0);

  if (browserName === "chromium") {
    const session = await page.context().newCDPSession(page);

    for (let step = 0; step <= 16; step++) {
      await session.send("Input.dispatchTouchEvent", {
        type: step === 0 ? "touchStart" : "touchMove",
        touchPoints: [{ x: 195, y: 620 - step * 20 }],
      });

      if (step === 5) {
        await expect.poll(top).toBeLessThan(compactTop - 60);
        expect(await top()).toBeGreaterThan(compactTop - 140);
      }
    }

    // Let native momentum finish before switching from touch to the mouse wheel.
    const settled = await page.evaluateHandle(() => ({
      done: new Promise<void>((resolve) => {
        document.addEventListener("scrollend", () => resolve(), { capture: true, once: true });
      }),
    }));

    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await settled.evaluate(({ done }) => done);
    await session.detach();
  } else {
    await wheel(2000);
  }

  await expect.poll(top).toBeLessThan(1);
  await page.mouse.move(195, 350);
  await wheel(2000);
  await expect(sheet.getByText("Your balance")).toBeInViewport();
  await expect(sheet.getByRole("heading", { name: "Timeline" })).toBeInViewport();
  await test.info().attach("Full-height timeline", {
    body: await page.screenshot(),
    contentType: "image/png",
  });

  await wheel(-2000);
  await expect.poll(top).toBeCloseTo(compactTop, 0);
  await sheet.getByRole("button", { name: "Close", exact: true }).click();
  await expect(sheet).toHaveCount(0);
  // The dialog leaves the accessibility tree before its exit ends. Reopening
  // during the exit keeps the expanded row, so wait until the sheet unmounts.
  await expect.poll(() => scroller.evaluate((el) => el.isConnected)).toBe(false);
  await history.click();
  await expect(edit).toBeVisible();
  await expect.poll(top).toBeCloseTo(initial, 0);

  // The transparent space used for expansion must still dismiss the sheet.
  await page.mouse.click(195, 120);
  await expect(sheet).toHaveCount(0);
});

test("the party timeline event sheet scrolls without expanding", async ({ harness, page }) => {
  const path = new URL(page.url()).pathname.split("/expense/")[0];
  await harness.navigate(`${path}/timeline`);
  await page.getByRole("button", { name: /Blair edited Cabin groceries/ }).click();
  const sheet = page.getByRole("dialog", { name: "Cabin groceries" });
  const action = sheet.getByRole("button", { name: "Open expense" });
  await expect(sheet).toBeVisible();
  await expect
    .poll(() => sheet.evaluate((el) => el.getBoundingClientRect().bottom))
    .toBeCloseTo(720, 0);
  await expect(action).not.toBeInViewport();
  await sheet.getByText("Split · Friend 1", { exact: true }).hover();
  await page.mouse.wheel(0, 2000);
  await expect(action).toBeInViewport();
  await expect(sheet.getByRole("heading", { name: "Cabin groceries" })).toBeInViewport();
  expect(await sheet.evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThan(0);
});

test("the party timeline event sheet covers the bottom on rotation", async ({ harness, page }) => {
  await page.setViewportSize({ width: 390, height: 844 });

  const path = new URL(page.url()).pathname.split("/expense/")[0];
  await harness.navigate(`${path}/timeline`);
  await page.getByRole("button", { name: /Blair edited Cabin groceries/ }).click();
  const sheet = page.getByRole("dialog", { name: "Cabin groceries" });
  await expect
    .poll(() => sheet.evaluate((el) => el.getBoundingClientRect().bottom))
    .toBeCloseTo(844, 0);

  // Freeze the spring so the first landscape layout cannot settle before we inspect it.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 100));
  await page.setViewportSize({ width: 844, height: 390 });

  const bottom = await page.locator("[data-sheet-surface]").evaluate(
    (surface) =>
      new Promise<number>((resolve) => {
        const observer = new ResizeObserver(() => {
          observer.disconnect();
          resolve(surface.getBoundingClientRect().bottom);
        });

        observer.observe(surface);
      }),
  );

  expect(bottom).toBeGreaterThanOrEqual(390);
});

test("history covers upward overdrag and dismisses by visible height", async ({ page }) => {
  const { sheet, top } = await openHistory(page);

  const bottomPixels = () =>
    page.screenshot({ clip: { x: 4, y: 712, width: 4, height: 4 }, scale: "css" });

  async function drag(distance: number) {
    const start = (await top()) + 16;
    await page.mouse.move(195, start);
    await page.mouse.down();

    // Linux WebKit can deliver every mouse move in one animation frame.
    // Spread the drag across frames so Motion samples a slow release.
    for (let step = 1; step <= 12; step++) {
      await page.mouse.move(195, start + (distance * step) / 12);
      await page.evaluate(() => new Promise(requestAnimationFrame));
    }
  }

  async function releaseSlowly() {
    // Let the pointer velocity decay so the release tests distance, not a flick.
    // oxlint-disable-next-line trizum-e2e/screen-readiness -- The release velocity is part of the gesture under test.
    await page.waitForTimeout(200);
    await page.mouse.up();
  }

  const compact = await top();
  const fill = await bottomPixels();
  await drag(-160);
  await expect.poll(top).toBeLessThan(compact - 20);
  // A bounding box can reach the bottom while the scrollport clips the paint.
  expect.soft(await bottomPixels()).toEqual(fill);
  await releaseSlowly();
  await expect.poll(top).toBeCloseTo(compact, 0);

  await drag(60);
  await releaseSlowly();
  await expect.poll(top).toBeCloseTo(compact, 0);
  await drag(165);
  await releaseSlowly();
  await expect(sheet).toHaveCount(0);

  const { expandEdit, scroller } = await openHistory(page);
  await expandEdit();
  await scroller.evaluate((el) => {
    el.scrollTop = 100;
  });
  await expect.poll(top).toBeCloseTo(152, 0);
  await drag(200);
  await releaseSlowly();
  await expect.poll(top).toBeCloseTo(152, 0);
  await drag(375);
  await releaseSlowly();
  await expect(sheet).toHaveCount(0);
});

test("Timeline keeps the selected filter when returning from an expense", async ({
  harness,
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 320, height: 640 });
  const path = new URL(page.url()).pathname.split("/expense/")[0];
  await harness.navigate(`${path}?tab=balances`);
  const screen = activeScreen(page);
  await screen.getByRole("button", { name: "Menu", exact: true }).tap();
  await activeMenu(page)
    .getByRole("menuitem", { name: /Timeline/ })
    .tap();

  const filters = screen.getByRole("group", { name: "Timeline" });
  const people = filters.getByRole("button", { name: "People" });
  const all = filters.getByRole("button", { name: "All" });
  await expect(all).toBeInViewport({ ratio: 1 });
  await expect(people).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 280, height: 640 });
  await expect(people).not.toBeInViewport({ ratio: 1 });
  await people.tap();
  await expect(people).toBeInViewport({ ratio: 1 });
  await expect(screen.getByText("No matching events")).toBeVisible();

  const edits = filters.getByRole("button", { name: "Edits" });
  await edits.tap();
  const edit = screen.getByRole("button", { name: /Blair edited Cabin groceries/ });
  await edit.tap();
  await activeDialog(page, "Cabin groceries").getByRole("button", { name: "Open expense" }).tap();
  const back = screen.getByRole("button", { name: "Go Back" });
  await waitForNavigationComplete(page, /\/expense\//);
  await back.tap();
  await expect(edits).toHaveAttribute("aria-pressed", "true");
  await expect(edit).toBeVisible();
  await back.tap();
  await expect(screen.getByRole("tab", { name: "Balances" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});
