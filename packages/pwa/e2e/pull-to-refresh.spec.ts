import { createImbalancedPartyFixture, defaultParticipants } from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";

test("keeps moving with resistance beyond the refresh threshold and cancels cleanly", async ({
  harness,
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });

  const seededParty = await harness.seedJoinedParty({
    fixture: createImbalancedPartyFixture(),
    memberParticipantId: defaultParticipants.blair.id,
  });

  await harness.navigate(`/party/${seededParty.partyId}?tab=balances`);
  const panel = page.getByRole("tabpanel", { name: "Balances" });
  await expect(panel).toBeVisible();
  const indicator = panel.locator('div[aria-hidden="true"]').first();
  await expect(indicator).toHaveCount(1);
  const heading = panel.getByRole("heading", { name: "How should I balance?" });
  await expect(heading).toBeVisible();

  const headerBottom = await page
    .getByRole("button", { name: "Sort balances" })
    .evaluate((element) => element.getBoundingClientRect().bottom);

  const indicatorBottom = () =>
    indicator.evaluate((element) => element.getBoundingClientRect().bottom);

  const contentTop = () => heading.evaluate((element) => element.getBoundingClientRect().top);
  const initialTop = await contentTop();
  const distance = async () => (await contentTop()) - initialTop;

  async function touch(type: string, y: number) {
    await heading.dispatchEvent(type, {
      touches:
        type === "touchcancel" || type === "touchend"
          ? []
          : [{ identifier: 1, clientX: 100, clientY: y }],
      changedTouches: [{ identifier: 1, clientX: 100, clientY: y }],
    });
  }

  await touch("touchstart", 100);
  await touch("touchmove", 500);
  await expect.poll(distance).toBeGreaterThan(96);
  const first = await distance();
  await touch("touchmove", 800);
  await expect.poll(distance).toBeGreaterThan(first + 5);
  expect((await distance()) - first).toBeLessThan(300 * 0.55);
  await touch("touchcancel", 800);
  await expect.poll(distance).toBe(0);

  // Reverse below the threshold before releasing. The indicator stays with the list.
  await touch("touchstart", 100);
  await touch("touchmove", 260);
  await expect.poll(distance).toBeGreaterThan(72);
  await touch("touchmove", 180);
  await expect.poll(distance).toBeCloseTo(44, 0);
  await expect.poll(indicatorBottom).toBeCloseTo(headerBottom + 44, 0);
  await touch("touchend", 180);
  await expect.poll(distance).toBe(0);
  await expect.poll(indicatorBottom).toBeCloseTo(headerBottom, 0);

  // A fast reversal can leave the cancellation spring with upward velocity.
  await touch("touchstart", 300);
  await touch("touchmove", 480);
  await expect.poll(distance).toBeGreaterThan(72);
  await touch("touchmove", 305);
  await touch("touchend", 305);

  const minimumTop = await heading.evaluate(async (element) => {
    let minimum = Infinity;

    for (let frame = 0; frame < 20; frame++) {
      await new Promise(requestAnimationFrame);
      minimum = Math.min(minimum, element.getBoundingClientRect().top);
    }

    return minimum;
  });

  expect(minimumTop).toBeGreaterThanOrEqual(initialTop - 0.5);
  await expect.poll(distance).toBe(0);

  // Chrome can withhold idle callbacks for seconds after a real touch.
  await page.evaluate(() => {
    window.requestIdleCallback = () => 1;
  });
  await touch("touchstart", 100);
  await touch("touchmove", 420);
  await expect.poll(distance).toBeGreaterThan(96);
  await touch("touchend", 420);
  const spinner = indicator.locator('use[href$="#lucide.loader-circle"]');
  await expect(spinner).toHaveCount(1);
  await expect(spinner).toHaveCount(0);
  await expect.poll(distance).toBe(0);
  await expect.poll(indicatorBottom).toBeCloseTo(headerBottom, 0);
});
