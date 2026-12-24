import type { Page } from "@playwright/test";
import {
  activeScreen,
  activeToast,
  expectSaveAndNavigationComplete,
  waitForNavigationComplete,
} from "./harness/activeScreen";
import { createPartyFixture, defaultParticipants } from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";

async function holdNextSaveAcknowledgment(page: Page) {
  await page.evaluate(() => {
    // oxlint-disable-next-line typescript/unbound-method -- Preserve the method for restoration; calls below use apply(this, args).
    const original = IDBDatabase.prototype.transaction;

    // SAFETY: The persistence test installs these optional release/restore hooks on window and removes them during cleanup.
    const testWindow = window as Window & {
      releasePersistenceTest?: () => void;
      restorePersistenceTest?: () => void;
    };

    // Every write is held until release, not only the next one: a screen kept alive under
    // the form can write in the background, and that write must not use up the hold.
    let holdWrites = true;
    const acknowledgeHeldWrites: (() => void)[] = [];

    testWindow.restorePersistenceTest = () => {
      IDBDatabase.prototype.transaction = original;
      testWindow.releasePersistenceTest?.();
      delete testWindow.restorePersistenceTest;
    };

    IDBDatabase.prototype.transaction = function (...args) {
      const transaction = original.apply(this, args);

      if (this.name === "trizum" && args[1] === "readwrite" && holdWrites) {
        // The adapter's oncomplete is installed after this listener. Hold only
        // its acknowledgment, while allowing the real IndexedDB write to commit.
        transaction.addEventListener("complete", (event) => {
          if (!holdWrites) return;

          event.stopImmediatePropagation();
          acknowledgeHeldWrites.push(() => transaction.oncomplete?.call(transaction, event));

          testWindow.releasePersistenceTest = () => {
            holdWrites = false;
            delete testWindow.releasePersistenceTest;
            acknowledgeHeldWrites.splice(0).forEach((acknowledge) => acknowledge());
          };
        });
      }

      return transaction;
    };
  });
}

async function releaseSaveAcknowledgment(page: Page) {
  // SAFETY: The persistence test installs these optional release/restore hooks on window and removes them during cleanup.
  await expect
    .poll(() =>
      page.evaluate(() =>
        Boolean(
          (window as Window & { releasePersistenceTest?: () => void }).releasePersistenceTest,
        ),
      ),
    )
    .toBe(true);
  await page.evaluate(async () => {
    // SAFETY: The persistence test installs these optional release/restore hooks on window and removes them during cleanup.
    (window as Window & { releasePersistenceTest?: () => void }).releasePersistenceTest?.();
    // Complete the submit microtasks and a render/history cycle before asserting
    // that a departed form cannot move the user's current history entry.
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
}

async function restoreSaveAcknowledgment(page: Page) {
  await page.evaluate(() => {
    // SAFETY: The persistence test installs these optional release/restore hooks on window and removes them during cleanup.
    (window as Window & { restorePersistenceTest?: () => void }).restorePersistenceTest?.();
  });
}

test("a confirmed details save survives an immediate document reload", async ({
  harness,
  page,
}) => {
  const fixture = createPartyFixture();
  fixture.party.name = "Before save";

  const { partyId } = await harness.seedJoinedParty({
    fixture,
    memberParticipantId: defaultParticipants.blair.id,
  });

  const screen = activeScreen(page);
  const settings = `/party/${partyId}/settings`;
  const details = `${settings}/details`;

  await harness.goto(settings);
  await screen.locator(`a[href="${details}"]`).click();
  await waitForNavigationComplete(page, details, { heading: "Party details" });
  await screen.getByLabel("Name", { exact: true }).fill("After save");
  await screen.getByRole("button", { name: "Save", exact: true }).click();
  await expectSaveAndNavigationComplete(page, {
    expectedPath: settings,
    toastText: "Party details saved!",
    heading: "Party Settings",
  });
  await expect(screen.getByRole("link", { name: /After save/ })).toBeVisible();
  await harness.goto(details);
  await expect(screen.getByLabel("Name", { exact: true })).toHaveValue("After save");
  await expect(screen.getByRole("button", { name: "Symbol", exact: true })).toHaveText("🏕️");
});

test("a failed details save keeps the draft available for retry", async ({
  harness,
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 375, height: 812 });

  const { partyId } = await harness.seedJoinedParty({
    fixture: createPartyFixture(),
    memberParticipantId: defaultParticipants.blair.id,
  });

  const screen = activeScreen(page);
  const settings = `/party/${partyId}/settings`;
  const details = `${settings}/details`;
  await harness.goto(settings);
  await screen.locator(`a[href="${details}"]`).click();
  await waitForNavigationComplete(page, details, { heading: "Party details" });
  await screen.getByLabel("Name", { exact: true }).fill("Retry this save");
  await page.evaluate(() => {
    // oxlint-disable-next-line typescript/unbound-method -- Preserve the method for restoration; calls below use apply(this, args).
    const original = IDBDatabase.prototype.transaction;

    // SAFETY: The persistence test installs these optional release/restore hooks on window and removes them during cleanup.
    const testWindow = window as Window & { restorePersistenceTest?: () => void };
    testWindow.restorePersistenceTest = () => {
      IDBDatabase.prototype.transaction = original;
      delete testWindow.restorePersistenceTest;
    };

    IDBDatabase.prototype.transaction = function (...args) {
      if (this.name === "trizum" && args[1] === "readwrite") {
        throw new DOMException("Synthetic storage failure", "QuotaExceededError");
      }

      return original.apply(this, args);
    };
  });

  try {
    const errorToast = activeToast(page, "Could not save party details. Please try again.", {
      exact: true,
    });

    await screen.getByRole("button", { name: "Save", exact: true }).click();
    await expect(errorToast).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${details}(?:[?].*)?$`));
    await expect(screen.getByLabel("Name", { exact: true })).toHaveValue("Retry this save");
    await expect(screen.getByRole("button", { name: "Save", exact: true })).toBeEnabled();
    await expect(activeToast(page, "Party details saved!", { exact: true })).toBeHidden();
    await expect
      .poll(async () => {
        const bounds = await errorToast.boundingBox();

        return Boolean(bounds && bounds.y >= 0 && bounds.y + bounds.height <= 812);
      })
      .toBe(true);
    await page.screenshot({ path: testInfo.outputPath("save-error-retains-draft.png") });
  } finally {
    await page.evaluate(() => {
      // SAFETY: The persistence test installs these optional release/restore hooks on window and removes them during cleanup.
      (window as Window & { restorePersistenceTest?: () => void }).restorePersistenceTest?.();
    });
  }

  await screen.getByLabel("Name", { exact: true }).fill("Weekend trip");
  await screen.getByLabel("Description", { exact: true }).fill("Updated on retry");
  await screen.getByRole("button", { name: "Save", exact: true }).click();
  await expectSaveAndNavigationComplete(page, {
    expectedPath: settings,
    toastText: "Party details saved!",
    heading: "Party Settings",
  });
  await expect(screen.getByRole("link", { name: /Weekend trip/ })).toBeVisible();
  await harness.goto(details);
  await expect(screen.getByLabel("Name", { exact: true })).toHaveValue("Weekend trip");
  await expect(screen.getByLabel("Description", { exact: true })).toHaveValue("Updated on retry");
});

test("details cannot change while their save acknowledgment is pending", async ({
  harness,
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 375, height: 812 });

  const { partyId } = await harness.seedJoinedParty({
    fixture: createPartyFixture(),
    memberParticipantId: defaultParticipants.blair.id,
  });

  const screen = activeScreen(page);
  const settings = `/party/${partyId}/settings`;
  const details = `${settings}/details`;
  await harness.goto(settings);
  await screen.locator(`a[href="${details}"]`).click();
  await waitForNavigationComplete(page, details, { heading: "Party details" });
  await screen.getByLabel("Name", { exact: true }).fill("Pending save");
  await holdNextSaveAcknowledgment(page);

  try {
    await screen.getByRole("button", { name: "Save", exact: true }).click();
    await expect(screen.getByRole("button", { name: "Submitting...", exact: true })).toBeVisible();
    await expect(screen.getByLabel("Name", { exact: true })).toBeDisabled();
    await expect(screen.getByLabel("Description", { exact: true })).toBeDisabled();
    await expect(screen.getByRole("button", { name: "Symbol", exact: true })).toBeDisabled();
    await page.screenshot({ path: testInfo.outputPath("save-pending-protected-fields.png") });
    // SAFETY: The persistence test installs these optional release/restore hooks on window and removes them during cleanup.
    await expect
      .poll(() =>
        page.evaluate(() =>
          Boolean(
            (window as Window & { releasePersistenceTest?: () => void }).releasePersistenceTest,
          ),
        ),
      )
      .toBe(true);
    await page.evaluate(() => {
      // SAFETY: The persistence test installs these optional release/restore hooks on window and removes them during cleanup.
      (window as Window & { releasePersistenceTest?: () => void }).releasePersistenceTest?.();
    });
    await waitForNavigationComplete(page, settings, { heading: "Party Settings" });
  } finally {
    await page.evaluate(() => {
      // SAFETY: The persistence test installs these optional release/restore hooks on window and removes them during cleanup.
      (window as Window & { restorePersistenceTest?: () => void }).restorePersistenceTest?.();
    });
  }

  await harness.goto(details);
  await expect(screen.getByLabel("Name", { exact: true })).toHaveValue("Pending save");
});

for (const back of ["header", "browser", "native-style"] as const) {
  test(`a pending save respects ${back} Back departure`, async ({ harness, page }) => {
    const { partyId } = await harness.seedJoinedParty({
      fixture: createPartyFixture(),
      memberParticipantId: defaultParticipants.blair.id,
    });

    const screen = activeScreen(page);
    const settings = `/party/${partyId}/settings`;
    const details = `${settings}/details`;
    await harness.goto(settings);
    await screen.locator(`a[href="${details}"]`).click();
    await waitForNavigationComplete(page, details, { heading: "Party details" });
    await screen.getByLabel("Name", { exact: true }).fill("Saved after leaving");
    await holdNextSaveAcknowledgment(page);

    try {
      await screen.getByRole("button", { name: "Save", exact: true }).click();
      await expect(
        screen.getByRole("button", { name: "Submitting...", exact: true }),
      ).toBeVisible();

      if (back === "header") {
        await screen.getByRole("button", { name: "Go Back", exact: true }).click();
      } else if (back === "browser") {
        await page.goBack();
      } else {
        await page.evaluate(() => window.history.go(-1));
      }

      await waitForNavigationComplete(page, settings, {
        ready: screen.getByRole("heading", { name: "Party Settings", exact: true }),
      });
      const departedEntry = await page.evaluate(() => window.history.state.__TSR_key);
      await releaseSaveAcknowledgment(page);
      await waitForNavigationComplete(page, settings, {
        ready: screen.getByRole("heading", { name: "Party Settings", exact: true }),
      });
      expect(await page.evaluate(() => window.history.state.__TSR_key)).toBe(departedEntry);
    } finally {
      await restoreSaveAcknowledgment(page);
    }

    await harness.goto(details);
    await expect(screen.getByLabel("Name", { exact: true })).toHaveValue("Saved after leaving");
  });
}
