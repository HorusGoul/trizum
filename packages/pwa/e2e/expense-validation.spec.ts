import { enterCalculatorValue } from "./harness/calculator";
import { createPartyFixture, defaultParticipants } from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";

test("Save directs an empty split to the participant list", async ({ harness, page }) => {
  const { partyId } = await harness.seedJoinedParty({
    fixture: createPartyFixture(),
    memberParticipantId: defaultParticipants.blair.id,
  });

  await harness.navigate(`/party/${partyId}/add`);
  const prompt = page.getByRole("alert").filter({ hasText: "Include at least one person" });
  const save = page.getByRole("button", { name: "Save", exact: true });

  await page.getByLabel("Title", { exact: true }).fill("Lunch");
  await expect(prompt).toBeHidden();
  await enterCalculatorValue(page.getByLabel("Amount", { exact: true }), "25");
  await save.click();
  await expect(prompt).toBeFocused();
  await expect(prompt).toBeInViewport();

  await page
    .getByRole("checkbox", { name: defaultParticipants.alex.name, exact: true })
    .press("Space");
  await expect(prompt).toBeHidden();
  await save.click();
  await expect(page.getByRole("heading", { name: "Lunch", exact: true })).toBeVisible();
});
