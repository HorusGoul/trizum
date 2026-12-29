import { activeDialog, activeScreen } from "./harness/activeScreen";
import { createPartyFixture, defaultParticipants } from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";

test("desktop select menus keep their size throughout opening", async ({ harness, page }) => {
  const { partyId } = await harness.seedJoinedParty({
    fixture: createPartyFixture(),
    memberParticipantId: defaultParticipants.blair.id,
  });

  await harness.navigate(`/party/${partyId}/add`);

  await page.setViewportSize({ width: 1280, height: 667 });

  for (const label of ["Currency", "Paid by"]) {
    const trigger = activeScreen(page).getByRole("button", { name: new RegExp(`${label}$`) });
    const triggerBox = await trigger.boundingBox();

    const capture = await page.evaluateHandle(() => {
      const frames: { width: number; height: number }[] = [];
      const started = performance.now();
      let opened: number | undefined;

      const result = new Promise<typeof frames>((resolve) => {
        const sample = () => {
          const popover = document.querySelector('[role="listbox"]')?.closest("[data-placement]");

          if (popover instanceof HTMLElement && Number(getComputedStyle(popover).opacity) > 0) {
            opened ??= performance.now();
            // Measure layout sizes so the intentional scale animation is excluded.
            frames.push({ width: popover.offsetWidth, height: popover.offsetHeight });
          }

          if (performance.now() - (opened ?? started) < (opened == null ? 2000 : 600)) {
            requestAnimationFrame(sample);
          } else {
            resolve(frames);
          }
        };

        requestAnimationFrame(sample);
      });

      return { frames: result };
    });

    await trigger.click();
    const frames = await capture.evaluate((capture) => capture.frames);
    await capture.dispose();
    expect(frames.length).toBeGreaterThan(3);
    const widths = frames.map((frame) => frame.width);
    const heights = frames.map((frame) => frame.height);
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1);
    expect(Math.abs(widths[0] - (triggerBox?.width ?? 0))).toBeLessThanOrEqual(1);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("listbox")).toBeHidden();
  }
});

test("the phone payer sheet selects a payer and dismisses before the expense", async ({
  harness,
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });

  const { partyId } = await harness.seedJoinedParty({
    fixture: createPartyFixture(),
    memberParticipantId: defaultParticipants.blair.id,
  });

  await harness.navigate(`/party/${partyId}/add`);
  const screen = activeScreen(page);
  const title = screen.getByLabel("Title", { exact: true });
  await title.fill("Pizza night");
  const trigger = screen.getByRole("button", { name: /Paid by$/ });
  await trigger.click();
  const sheet = activeDialog(page, "Paid by");
  const alex = sheet.getByRole("option", { name: "Alex", exact: true });
  await expect(alex.getByText("A", { exact: true })).toBeVisible();
  await alex.click();
  await expect(sheet).toBeHidden();
  await expect(trigger.getByText("A", { exact: true })).toBeVisible();
  await expect(trigger).toContainText("Alex");
  await trigger.press("Enter");
  await expect(sheet.getByRole("option", { name: "Alex", selected: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(sheet).toBeVisible();
  await page.goBack();
  await expect(sheet).toBeHidden();
  await expect(title).toHaveValue("Pizza night");
  await expect(trigger).toContainText("Alex");
});
