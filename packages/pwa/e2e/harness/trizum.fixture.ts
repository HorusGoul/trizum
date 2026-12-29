/// <reference types="node" />

import type {} from "../../src/lib/testing/browserHarnessApi.ts";
import type { MigrationData } from "../../src/models/migrationData.ts";
import type { Party } from "../../src/models/party";
import { expect, test as base, type Page } from "@playwright/test";

import { isValidDocumentId, type DocumentId } from "@automerge/automerge-repo/slim";
import type {
  InternalPartyListSeed,
  InternalPartyListSnapshot,
} from "../../src/lib/testing/browserHarness.ts";
import {
  activeDialog,
  activeScreen,
  waitForAppWorkerReady,
  waitForNavigationComplete,
  waitForStackSettled,
} from "./activeScreen.ts";

type PartyListSeed = InternalPartyListSeed;

interface JoinedPartySeed {
  fixture: MigrationData;
  memberParticipantId: string;
  openLastPartyOnLaunch?: boolean;
}

interface JoinedPartyThroughUiSeed {
  fixture: MigrationData;
  participantName: string;
}

type PartyListSnapshot = InternalPartyListSnapshot;

export interface BrowserHarness {
  setPartyBoost(partyId: DocumentId, boost: Party["boost"]): Promise<void>;
  goto(path?: string): Promise<void>;
  gotoHome(): Promise<void>;
  navigate(path: string): Promise<void>;
  gotoParty(partyId: string, tab?: "expenses" | "balances" | "stats"): Promise<void>;
  seedParty(fixture: MigrationData): Promise<{
    joinCode: string;
    joinUrl: string;
    partyId: DocumentId;
  }>;
  seedParties(fixtures: MigrationData[]): Promise<
    {
      joinCode: string;
      joinUrl: string;
      partyId: DocumentId;
    }[]
  >;
  seedPartyList(seed: PartyListSeed): Promise<{
    partyListId: DocumentId;
  }>;
  createDeferredPartyList(seed: PartyListSeed): Promise<{
    partyListId: DocumentId;
  }>;
  getDocumentState(documentId: string): Promise<string | undefined>;
  releaseDeferredPartyList(partyListId: string): Promise<void>;
  seedJoinableParty(fixture: MigrationData): Promise<{
    joinCode: string;
    joinUrl: string;
    partyId: DocumentId;
  }>;
  joinSeededParty(seed: JoinedPartyThroughUiSeed): Promise<{
    joinCode: string;
    joinUrl: string;
    partyId: DocumentId;
  }>;
  seedJoinedParty(seed: JoinedPartySeed): Promise<{
    joinCode: string;
    joinUrl: string;
    partyId: DocumentId;
  }>;
  recalculatePartyBalances(partyId: DocumentId): Promise<void>;
  readPartyList(): Promise<PartyListSnapshot>;
  selectParticipantIdentity(participantName: string): Promise<void>;
}

function createOfflinePath(pathname = "/") {
  const url = new URL(pathname, "http://trizum.local");
  url.searchParams.set("__internal_offline_only", "true");

  return `${url.pathname}${url.search}${url.hash}`;
}

function isSentryUrl(url: URL) {
  return url.hostname === "sentry.io" || url.hostname.endsWith(".sentry.io");
}

export function createBrowserHarness(
  page: Page,
  target: "candidate" | "reference" = "candidate",
): BrowserHarness {
  async function hasInternalHooks() {
    return page
      .evaluate(() => {
        const internalWindow = window;

        return (
          internalWindow.__internal_createPartyFromMigrationData instanceof Function &&
          internalWindow.__internal_createDeferredPartyListState instanceof Function &&
          internalWindow.__internal_getDocumentState instanceof Function &&
          internalWindow.__internal_releaseDeferredPartyListState instanceof Function &&
          internalWindow.__internal_seedPartyListState instanceof Function &&
          internalWindow.__internal_readPartyListState instanceof Function &&
          internalWindow.__internal_recalculatePartyBalances instanceof Function &&
          internalWindow.__internal_getBalanceDocumentStates instanceof Function
        );
      })
      .catch(() => false);
  }

  async function goto(path = "/") {
    await page.goto(createOfflinePath(path));

    // Older comparison builds predate the router snapshot hook. The visual
    // suite also checks the destination heading or menu on both builds.
    if (
      target === "reference" &&
      !(await page.evaluate(() => window.__internal_getStackState instanceof Function))
    ) {
      await expect(activeScreen(page)).toBeVisible();

      return;
    }

    await waitForStackSettled(page);
  }

  async function navigate(path: string) {
    const nextUrl = new URL(createOfflinePath(path), "http://trizum.local");
    nextUrl.searchParams.delete("__internal_offline_only");
    const nextPath = `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`;

    await page.evaluate((targetPath) => {
      const url = new URL(targetPath, window.location.origin);
      window.history.pushState({}, "", `${url.pathname}${url.search}${url.hash}`);
      window.dispatchEvent(new PopStateEvent("popstate"));
    }, nextPath);

    await waitForNavigationComplete(page, nextPath);
  }

  async function waitForInternalHooks() {
    await expect
      .poll(async () => {
        return hasInternalHooks();
      })
      .toBe(true);
  }

  async function bootstrapForSeeding() {
    if (!(await hasInternalHooks())) {
      await goto("/");
    }

    await waitForInternalHooks();
  }

  function buildPartySeedResult(partyId: DocumentId) {
    return {
      joinCode: partyId,
      joinUrl: `/party/${partyId}`,
      partyId,
    };
  }

  async function seedParty(fixture: MigrationData) {
    await bootstrapForSeeding();

    const partyId = await createPartyWithRecalculatedBalances(fixture);

    return buildPartySeedResult(partyId);
  }

  async function seedParties(fixtures: MigrationData[]) {
    await bootstrapForSeeding();

    const partyIds: DocumentId[] = [];

    for (const fixture of fixtures) {
      partyIds.push(await createPartyWithRecalculatedBalances(fixture));
    }

    return partyIds.map(buildPartySeedResult);
  }

  async function seedPartyList(seed: PartyListSeed) {
    await bootstrapForSeeding();

    return writePartyList(seed);
  }

  async function createDeferredPartyList(seed: PartyListSeed) {
    await bootstrapForSeeding();

    return page.evaluate(async (nextSeed) => {
      const internalWindow = window;

      return internalWindow.__internal_createDeferredPartyListState(nextSeed);
    }, seed);
  }

  async function getDocumentState(documentId: string) {
    if (!isValidDocumentId(documentId)) return undefined;

    await waitForInternalHooks();

    return page.evaluate((nextDocumentId) => {
      const internalWindow = window;

      return internalWindow.__internal_getDocumentState(nextDocumentId);
    }, documentId);
  }

  async function releaseDeferredPartyList(partyListId: string) {
    if (!isValidDocumentId(partyListId))
      throw new Error("Expected a valid deferred party-list document ID");

    await waitForInternalHooks();

    await page.evaluate((nextPartyListId) => {
      const internalWindow = window;
      internalWindow.__internal_releaseDeferredPartyListState(nextPartyListId);
    }, partyListId);
  }

  async function seedJoinableParty(fixture: MigrationData) {
    return seedParty(fixture);
  }

  async function joinSeededParty({ fixture, participantName }: JoinedPartyThroughUiSeed) {
    const seededParty = await seedJoinableParty(fixture);
    const screen = activeDialog(page, "Join a party");

    await navigate("/join");
    await screen.getByLabel("Link or code").fill(seededParty.joinCode);
    await screen.getByRole("button", { name: "Join" }).click();
    await waitForNavigationComplete(page, `/party/${seededParty.partyId}/who`, {
      heading: "Who are you?",
    });
    await selectParticipantIdentity(participantName);
    await waitForNavigationComplete(page, `/party/${seededParty.partyId}?tab=expenses`);
    await expect
      .poll(async () => {
        const partyList = await readPartyList();

        return partyList.parties[seededParty.partyId];
      })
      .toBe(true);

    return seededParty;
  }

  async function seedJoinedParty({
    fixture,
    memberParticipantId,
    openLastPartyOnLaunch = false,
  }: JoinedPartySeed) {
    await test.step("Initialize offline party fixture", bootstrapForSeeding);

    const partyId = await createPartyWithRecalculatedBalances(fixture);

    await test.step("Save joined party list", () =>
      writePartyList({
        username: "Harness User",
        phone: "",
        openLastPartyOnLaunch,
        lastOpenedPartyId: openLastPartyOnLaunch ? partyId : null,
        parties: {
          [partyId]: true,
        },
        participantInParties: {
          [partyId]: memberParticipantId,
        },
      }));

    return buildPartySeedResult(partyId);
  }

  async function readPartyList() {
    await waitForInternalHooks();

    return page.evaluate(async () => {
      const internalWindow = window;

      return internalWindow.__internal_readPartyListState();
    });
  }

  async function gotoParty(partyId: string, tab: "expenses" | "balances" | "stats" = "expenses") {
    await goto(`/party/${partyId}?tab=${tab}`);
  }

  async function selectParticipantIdentity(participantName: string) {
    const screen = activeScreen(page);

    await screen.getByRole("radio", { name: participantName }).click({
      force: true,
    });
    await screen.getByRole("button", { name: /save|guardar/i }).click();
  }

  async function setPartyBoost(partyId: DocumentId, boost: Party["boost"]) {
    await page.waitForFunction(() => window.__internal_setPartyBoost instanceof Function);
    await page.evaluate(
      async ({ partyId, boost }) => {
        const setPartyBoost = window.__internal_setPartyBoost;

        if (!setPartyBoost) throw new Error("Expected the E2E party boost hook to be installed");

        await setPartyBoost(partyId, boost);
      },
      { partyId, boost },
    );
  }

  async function createParty(fixture: MigrationData) {
    return page.evaluate(async (data) => {
      const internalWindow = window;

      return internalWindow.__internal_createPartyFromMigrationData(data);
    }, fixture);
  }

  async function createPartyWithRecalculatedBalances(fixture: MigrationData) {
    const partyId = await test.step(`Create party with ${fixture.expenses.length} expenses`, () =>
      createParty(fixture));

    await recalculatePartyBalances(partyId);

    return partyId;
  }

  async function recalculatePartyBalances(partyId: DocumentId) {
    await test.step("Wait for app worker readiness", async () => {
      await waitForInternalHooks();
      await waitForAppWorkerReady(page);
    });

    await test.step("Recalculate party balances", async () => {
      // Capture readiness while the page is still available, before Playwright tears it down.
      const diagnostic = setTimeout(() => {
        process.stderr.write(
          "Balance recalculation still pending after 5s. Reading local document states.\n",
        );
        void page
          .evaluate(
            (id) =>
              window.__internal_getBalanceDocumentStates?.(id) ?? {
                party: window.__internal_getDocumentState(id) ?? "missing",
              },
            partyId,
          )
          .then(
            (states) => process.stderr.write(`Balance document states ${JSON.stringify(states)}\n`),
            (error) => process.stderr.write(`Could not read balance document states ${error}\n`),
          );
      }, 5_000);

      try {
        const calculated = await page.evaluate(
          (id) => window.__internal_recalculatePartyBalances(id),
          partyId,
        );

        expect(calculated, "Expected party balances to be recalculated").toBe(true);
      } finally {
        clearTimeout(diagnostic);
      }
    });
  }

  async function writePartyList(seed: PartyListSeed) {
    return page.evaluate(async (nextSeed) => {
      const internalWindow = window;

      return internalWindow.__internal_seedPartyListState(nextSeed);
    }, seed);
  }

  return {
    setPartyBoost,
    goto,
    gotoHome: () => goto("/"),
    navigate,
    gotoParty,
    seedParty,
    seedParties,
    seedPartyList,
    createDeferredPartyList,
    getDocumentState,
    releaseDeferredPartyList,
    seedJoinableParty,
    joinSeededParty,
    seedJoinedParty,
    recalculatePartyBalances,
    readPartyList,
    selectParticipantIdentity,
  };
}

export const test = base.extend<{
  harness: BrowserHarness;
}>({
  context: async ({ context }, applyContext) => {
    await context.route(isSentryUrl, async (route) => {
      await route.abort();
    });

    await applyContext(context);
  },
  harness: async ({ page }, applyHarness) => {
    await applyHarness(createBrowserHarness(page));
  },
});

test.use({
  serviceWorkers: "block",
});

export { expect };
