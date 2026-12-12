import { enterCalculatorValue } from "./harness/calculator";
import { createImbalancedPartyFixture, defaultParticipants } from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";
import { ExpenseDetailPage } from "./pages/expense-detail.page";
import { ExpenseEditorPage } from "./pages/expense-editor.page";
import { PartyPage } from "./pages/party.page";

test.use({ hasTouch: true, viewport: { width: 390, height: 720 }, reducedMotion: "no-preference" });

test.beforeEach(async ({ harness, page }) => {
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

  const frames = await sheet.evaluateHandle((dialog) => {
    const positions: number[] = [];
    let frame = requestAnimationFrame(record);

    function record() {
      positions.push(dialog.getBoundingClientRect().top);
      frame = requestAnimationFrame(record);
    }

    return () => {
      cancelAnimationFrame(frame);

      return positions;
    };
  });

  await edit.click();
  await expect(sheet.getByText("Split · Friend 30")).toBeAttached();
  await expect.poll(top).toBeCloseTo(720 * 0.35, 0);
  const positions = await frames.evaluate((stop) => stop());
  const compact = await top();
  expect(positions.some((position) => position < initial - 1 && position > compact + 1)).toBe(true);

  await test.info().attach("Timeline before scrolling", {
    body: await page.screenshot(),
    contentType: "image/png",
  });

  if (browserName === "chromium") {
    const session = await page.context().newCDPSession(page);

    for (let step = 0; step <= 8; step++) {
      await session.send("Input.dispatchTouchEvent", {
        type: step === 0 ? "touchStart" : "touchMove",
        touchPoints: [{ x: 195, y: 620 - step * 20 }],
      });
    }

    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await session.detach();
  } else {
    await edit.hover();
    await page.mouse.wheel(0, 100);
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

  await sheet.getByRole("button", { name: "Close", exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await history.click();
  await expect(edit).toBeVisible();
  await expect.poll(top).toBeCloseTo(initial, 0);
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
