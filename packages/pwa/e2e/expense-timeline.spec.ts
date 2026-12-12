import { enterCalculatorValue } from "./harness/calculator";
import { createImbalancedPartyFixture, defaultParticipants } from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";
import { ExpenseDetailPage } from "./pages/expense-detail.page";
import { ExpenseEditorPage } from "./pages/expense-editor.page";
import { PartyPage } from "./pages/party.page";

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

test("expense history grows with edit details, expands on scroll and reopens compact", async ({
  page,
  browserName,
}) => {
  const history = page.getByRole("button", { name: /Edited .* by Blair/ });
  await history.click();
  const sheet = page.getByRole("dialog", { name: "Timeline" });
  const edit = sheet.getByRole("button", { name: /edited this expense/ });
  await expect(edit).toBeVisible();
  const top = () => sheet.evaluate((dialog) => dialog.getBoundingClientRect().top);
  await expect
    .poll(() => sheet.evaluate((el) => el.getBoundingClientRect().bottom))
    .toBeCloseTo(720, 0);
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
  // Use the keyboard while the save toast can still cover the row.
  async function toggleEdit() {
    const before = await top();
    await edit.press("Enter");
    await sheet.evaluate(
      (dialog) =>
        new Promise<void>((resolve) => {
          const observer = new ResizeObserver(() => {
            observer.disconnect();
            resolve();
          });

          observer.observe(dialog);
        }),
    );
    expect(await top()).toBeCloseTo(before, 0);
    await page.clock.runFor(1000);
  }

  await toggleEdit();
  await expect(sheet.getByText("Split · Friend 30")).toBeAttached();
  const compact = await top();
  expect(compact).toBeCloseTo(720 * 0.35, 0);
  await toggleEdit();
  expect(await top()).toBeCloseTo(initial, 0);

  // Collapsing after a partial scroll must start at the visible edge,
  // even when the browser immediately clamps the scroll position to zero.
  await toggleEdit();
  // Linux WebKit can drop wheel input while the animation clock is paused.
  // Position the native scroller directly for this frame-by-frame check.
  await sheet.evaluate((dialog) => {
    let scroller = dialog.parentElement;

    while (scroller && getComputedStyle(scroller).overflowY !== "auto") {
      scroller = scroller.parentElement;
    }

    if (!scroller) throw new Error("Expected a scrollable timeline");
    scroller.scrollTop = 190;
  });
  await expect.poll(top).toBeCloseTo(compact - 190, 0);
  await toggleEdit();
  expect(await top()).toBeCloseTo(initial, 0);
  await page.clock.resume();
  const positions = await frames.evaluate((stop) => stop());
  expect(positions.some(({ top }) => top < initial - 1 && top > compact + 1)).toBe(true);
  expect(Math.min(...positions.map(({ bottom }) => bottom))).toBeGreaterThanOrEqual(719);

  await edit.click();
  await expect.poll(top).toBeCloseTo(compact, 0);

  await test.info().attach("Timeline before scrolling", {
    body: await page.screenshot(),
    contentType: "image/png",
  });

  // A small scroll should lift the header by the same amount, with the
  // first row still in place beneath it. Reversing the scroll lowers both.
  await edit.hover();
  const rowOffset = () => edit.evaluate((row) => row.getBoundingClientRect().top);
  const initialRow = await rowOffset();

  // Sample before any JS scroll handler can catch up to the native scroll.
  const firstScroll = await edit.evaluateHandle((row) => {
    const header = document.querySelector("[data-modal-sheet-drag-handle]")!;
    const gap = () => row.getBoundingClientRect().top - header.getBoundingClientRect().top;
    const initialGap = gap();

    return {
      drift: new Promise<number>((resolve) => {
        document.addEventListener("scroll", () => resolve(gap() - initialGap), {
          capture: true,
          once: true,
        });
      }),
    };
  });

  await page.mouse.wheel(0, 40);
  expect(await firstScroll.evaluate(({ drift }) => drift)).toBeCloseTo(0, 0);
  await expect.poll(top).toBeCloseTo(compact - 40, 0);
  expect(await rowOffset()).toBeCloseTo(initialRow - 40, 0);
  await page.mouse.wheel(0, -20);
  await expect.poll(top).toBeCloseTo(compact - 20, 0);

  if (browserName === "chromium") {
    const session = await page.context().newCDPSession(page);

    for (let step = 0; step <= 16; step++) {
      await session.send("Input.dispatchTouchEvent", {
        type: step === 0 ? "touchStart" : "touchMove",
        touchPoints: [{ x: 195, y: 620 - step * 20 }],
      });

      if (step === 5) {
        await expect.poll(top).toBeLessThan(compact - 60);
        expect(await top()).toBeGreaterThan(compact - 140);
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
    await page.mouse.wheel(0, 300);
  }

  await expect.poll(top).toBeLessThan(1);
  await page.mouse.move(195, 350);
  await page.mouse.wheel(0, 2000);
  await expect(sheet.getByText("Your balance")).toBeInViewport();
  await expect(sheet.getByRole("heading", { name: "Timeline" })).toBeInViewport();
  await test.info().attach("Full-height timeline", {
    body: await page.screenshot(),
    contentType: "image/png",
  });

  await page.mouse.wheel(0, -2000);
  await expect.poll(top).toBeCloseTo(compact, 0);
  await sheet.getByRole("button", { name: "Close", exact: true }).click();
  await expect(sheet).toHaveCount(0);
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

test("history covers upward overdrag and dismisses by visible height", async ({ page }) => {
  const history = page.getByRole("button", { name: /Edited .* by Blair/ });
  const sheet = page.getByRole("dialog", { name: "Timeline" });
  const edit = sheet.getByRole("button", { name: /edited this expense/ });
  const top = () => sheet.evaluate((el) => el.getBoundingClientRect().top);

  const bottomPixels = () =>
    page.screenshot({ clip: { x: 4, y: 712, width: 4, height: 4 }, scale: "css" });

  async function open() {
    await history.click();
    await expect(edit).toBeVisible();
    await expect
      .poll(() => sheet.evaluate((el) => el.getBoundingClientRect().bottom))
      .toBeCloseTo(720, 0);
  }

  async function drag(distance: number) {
    const start = (await top()) + 16;
    await page.mouse.move(195, start);
    await page.mouse.down();
    await page.mouse.move(195, start + distance, { steps: 12 });
  }

  async function releaseSlowly() {
    // Let the pointer velocity decay so the release tests distance, not a flick.
    await page.waitForTimeout(200);
    await page.mouse.up();
  }

  await open();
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

  await open();
  await edit.click();
  await expect.poll(top).toBeCloseTo(252, 0);
  await edit.hover();
  await page.mouse.wheel(0, 100);
  await expect.poll(top).toBeCloseTo(152, 0);
  await drag(200);
  await releaseSlowly();
  await expect.poll(top).toBeCloseTo(152, 0);
  await drag(375);
  await releaseSlowly();
  await expect(sheet).toHaveCount(0);
});
