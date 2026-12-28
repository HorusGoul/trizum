import { activeScreen } from "./harness/activeScreen";
import { ExpensePage } from "./pages/expense.page";
import { PartyPage } from "./pages/party.page";
import { TransferDebtPage } from "./pages/transfer-debt.page";
import {
  createDebtTransferDestinationFixture,
  createSettlementPartyFixture,
  debtTransferJourney,
  defaultParticipants,
} from "./harness/scenarios";
import { expect, test } from "./harness/trizum.fixture";

test.describe("Debt transfer", () => {
  test("moves a debt from one joined party to another through balances", async ({
    harness,
    page,
  }) => {
    const expensePage = new ExpensePage(page);
    const originPartyPage = new PartyPage(page);
    const destinationPartyPage = new PartyPage(page);
    const transferDebtPage = new TransferDebtPage(page);

    const originAction = {
      actionLabel: "Pay" as const,
      fromLabel: `${defaultParticipants.blair.name} (me)`,
      toLabel: defaultParticipants.alex.name,
    };

    const destinationAction = {
      actionLabel: "Pay" as const,
      fromLabel: `${debtTransferJourney.destinationMemberParticipant.name} (me)`,
      toLabel: debtTransferJourney.destinationCreditorParticipant.name,
    };

    const [originParty, destinationParty] =
      await test.step("seed both parties in one browser boot", async () =>
        harness.seedParties([
          createSettlementPartyFixture(),
          createDebtTransferDestinationFixture(),
        ]));

    await test.step("join both parties in the local party list", async () => {
      await harness.seedPartyList({
        username: "Harness User",
        phone: "",
        parties: {
          [originParty.partyId]: true,
          [destinationParty.partyId]: true,
        },
        participantInParties: {
          [originParty.partyId]: debtTransferJourney.originMemberParticipantId,
          [destinationParty.partyId]: debtTransferJourney.destinationMemberParticipant.id,
        },
      });
    });

    await test.step("open balances in the origin party and confirm the transfer action is available", async () => {
      await harness.navigate(`/party/${originParty.partyId}?tab=balances`);
      await originPartyPage.expectLoaded(originParty.partyId, debtTransferJourney.originPartyName);
      await originPartyPage.expectSettlementActionVisible(originAction);
      await expect(originPartyPage.transferDebtButton).toBeVisible();
    });

    await test.step("choose the recommended destination creditor", async () => {
      await originPartyPage.transferDebtButton.click();

      await transferDebtPage.expectLoaded();
      await transferDebtPage.expectSearchParams({
        amount: "3000",
        fromId: defaultParticipants.blair.id,
        toId: defaultParticipants.alex.id,
      });
      await transferDebtPage.expectParticipantStep();
      await transferDebtPage.expectRecommendedParticipant(
        debtTransferJourney.destinationCreditorParticipant.name,
      );
      await transferDebtPage.chooseParticipant(
        debtTransferJourney.destinationCreditorParticipant.name,
      );
    });

    await test.step("Back revisits the creditor before leaving the transfer", async () => {
      await transferDebtPage.expectConfirmationStep();
      await activeScreen(page).getByRole("button", { name: "Go Back" }).click();
      await transferDebtPage.expectParticipantStep();
      await transferDebtPage.chooseParticipant(
        debtTransferJourney.destinationCreditorParticipant.name,
      );
    });

    await test.step("complete the transfer and settle the origin party balance", async () => {
      await transferDebtPage.completeTransfer();
      await expensePage.expectLoaded("Debt transfer to another party");

      await page.goBack();
      await expect(page).toHaveURL(
        new RegExp(`/party/${originParty.partyId}\\?tab=balances(?:&.*)?$`),
      );
      await harness.recalculatePartyBalances(originParty.partyId);
      await originPartyPage.expectSettlementActionRemoved(originAction);
      await originPartyPage.expectFullySettled();
    });

    await test.step("show the transferred debt as a new balance action in the destination party", async () => {
      await harness.recalculatePartyBalances(destinationParty.partyId);
      await harness.navigate(`/party/${destinationParty.partyId}?tab=balances`);
      await destinationPartyPage.expectLoaded(
        destinationParty.partyId,
        debtTransferJourney.destinationPartyName,
      );
      await destinationPartyPage.expectSettlementActionVisible(destinationAction);
    });
  });

  test("transfers an archived creditor’s debt to the only eligible destination creditor", async ({
    harness,
    page,
  }) => {
    const originPartyPage = new PartyPage(page);
    const transferDebtPage = new TransferDebtPage(page);

    const origin = createSettlementPartyFixture();
    const { alex } = defaultParticipants;

    const [originParty, destinationParty] = await harness.seedParties([
      {
        ...origin,
        party: {
          ...origin.party,
          participants: { ...origin.party.participants, [alex.id]: { ...alex, isArchived: true } },
        },
      },
      createDebtTransferDestinationFixture({
        includeExtraParticipant: false,
      }),
    ]);

    await harness.seedPartyList({
      username: "Harness User",
      phone: "",
      parties: {
        [originParty.partyId]: true,
        [destinationParty.partyId]: true,
      },
      participantInParties: {
        [originParty.partyId]: debtTransferJourney.originMemberParticipantId,
        [destinationParty.partyId]: debtTransferJourney.destinationMemberParticipant.id,
      },
    });

    await harness.navigate(`/party/${originParty.partyId}?tab=balances`);
    await originPartyPage.transferDebtButton.click();

    await transferDebtPage.expectLoaded();
    await transferDebtPage.completeTransfer();
    await new ExpensePage(page).expectLoaded("Debt transfer to another party");
  });

  test("hides the transfer action when no destination can receive the debt", async ({
    harness,
    page,
  }) => {
    const originPartyPage = new PartyPage(page);

    const originAction = {
      actionLabel: "Pay" as const,
      fromLabel: `${defaultParticipants.blair.name} (me)`,
      toLabel: defaultParticipants.alex.name,
    };

    const [originParty, destinationParty] = await harness.seedParties([
      createSettlementPartyFixture(),
      createDebtTransferDestinationFixture({
        includeCreditor: false,
        includeExtraParticipant: false,
      }),
    ]);

    await harness.seedPartyList({
      username: "Harness User",
      phone: "",
      parties: {
        [originParty.partyId]: true,
        [destinationParty.partyId]: true,
      },
      participantInParties: {
        [originParty.partyId]: debtTransferJourney.originMemberParticipantId,
        [destinationParty.partyId]: debtTransferJourney.destinationMemberParticipant.id,
      },
    });

    await harness.navigate(`/party/${originParty.partyId}?tab=balances`);
    await originPartyPage.expectLoaded(originParty.partyId, debtTransferJourney.originPartyName);
    await originPartyPage.expectSettlementActionVisible(originAction);
    await expect(originPartyPage.transferDebtButton).toHaveCount(0);
  });
});

test("rejects stale amounts and returns from a direct link to Balances", async ({
  page,
  harness,
}) => {
  const { partyId } = await harness.seedJoinedParty({
    fixture: createSettlementPartyFixture(),
    memberParticipantId: defaultParticipants.blair.id,
  });

  const link = `/party/${partyId}/transfer-debt?fromId=${defaultParticipants.blair.id}&toId=${defaultParticipants.alex.id}&amount=`;
  const screen = activeScreen(page);
  await harness.goto(link + "2999");
  await expect(screen.getByText("This debt is no longer available")).toBeVisible();
  await expect(new TransferDebtPage(page).confirmTransferButton).toHaveCount(0);
  await screen.getByRole("button", { name: "Go Back" }).click();
  await expect(page).toHaveURL(/tab=balances/);
  await harness.goto(link + "3000");
  await expect(screen.getByText("No destination party available")).toBeVisible();
});

test("chooses a party, distinguishes namesakes and backs out without transferring", async ({
  page,
  harness,
}) => {
  await page.setViewportSize({ width: 320, height: 400 });
  const duplicate = createDebtTransferDestinationFixture();
  duplicate.party.participants[defaultParticipants.casey.id].name = "Alex";
  duplicate.party.participants[debtTransferJourney.destinationCreditorParticipant.id].name = "Alex";
  const other = createDebtTransferDestinationFixture({ includeExtraParticipant: false });
  other.party.participants[debtTransferJourney.destinationCreditorParticipant.id].name = "Álex";
  const foreign = createDebtTransferDestinationFixture();

  const [origin, city, lake, abroad] = await harness.seedParties([
    createSettlementPartyFixture(),
    duplicate,
    { ...other, party: { ...other.party, name: "Lake house" } },
    { ...foreign, party: { ...foreign.party, name: "London", currency: "GBP" } },
  ]);

  const ids = [origin, city, lake, abroad].map((p) => p.partyId);
  await harness.seedPartyList({
    username: "Blair",
    phone: "",
    parties: Object.fromEntries(ids.map((id) => [id, true])),
    participantInParties: Object.fromEntries(
      ids.map((id) => [
        id,
        id === origin.partyId
          ? defaultParticipants.blair.id
          : debtTransferJourney.destinationMemberParticipant.id,
      ]),
    ),
  });
  await harness.navigate(`/party/${origin.partyId}?tab=balances`);
  const party = new PartyPage(page);
  const transfer = new TransferDebtPage(page);
  const screen = activeScreen(page);
  const balances = screen.getByRole("tabpanel", { name: "Balances" });
  await expect(party.transferDebtButton).toBeVisible();
  await balances.evaluate((panel) => {
    panel.scrollTop = 40;
  });
  await expect(balances).toHaveJSProperty("scrollTop", 40);
  await party.transferDebtButton.click();
  await expect(transfer.partyStep).toBeVisible();
  await expect(transfer.partyStep.getByText("London")).toHaveCount(0);
  const suggested = transfer.partyStep.getByRole("region", { name: "Suggested" });
  const others = transfer.partyStep.getByRole("region", { name: "Other parties" });
  await expect(suggested.getByRole("button")).toHaveCount(1);
  await expect(others.getByRole("button")).toHaveCount(1);
  await expect(others.getByRole("button", { name: /City break/ })).toBeVisible();
  await suggested.getByRole("button", { name: /Lake house/ }).click();
  await transfer.expectConfirmationStep();
  await screen.getByRole("button", { name: "Go Back" }).click();
  await transfer.partyStep.getByRole("button", { name: /City break/ }).click();
  await transfer.expectParticipantStep();
  await expect(transfer.participantStep.getByRole("heading", { name: "Suggested" })).toHaveCount(0);
  await transfer.participantStep.getByRole("button", { name: /Option 2/ }).press("Enter");
  await expect(transfer.confirmationStep).toContainText("Alex (Option 2)");
  await expect(transfer.confirmationStep).toBeFocused();
  await page.goBack();
  await transfer.expectParticipantStep();
  await screen.getByRole("button", { name: "Go Back" }).click();
  await expect(transfer.partyStep).toBeVisible();
  await screen.getByRole("button", { name: "Go Back" }).click();
  await expect(party.transferDebtButton).toBeVisible();
  await expect(balances).toHaveJSProperty("scrollTop", 40);
  await expect(page).toHaveURL(/tab=balances/);
});
