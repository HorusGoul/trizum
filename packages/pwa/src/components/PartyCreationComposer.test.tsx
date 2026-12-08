// @vitest-environment jsdom

import { act, Suspense } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nProvider } from "@lingui/react";
import { Repo } from "@automerge/automerge-repo";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import * as analytics from "#src/lib/analytics.ts";
import { RepoContext } from "#src/lib/automerge/RepoContext.ts";
import { documentCache } from "#src/lib/automerge/suspense-hooks.ts";
import { initializeI18n } from "#src/lib/i18n.ts";
import { getPartyListHandle } from "#src/models/partyList.ts";
import type { Party } from "#src/models/party.ts";
import { PwaUIProvider } from "./PwaUIProvider.tsx";
import { PartyCreationComposer, type CreatedPartyResult } from "./PartyCreationComposer.tsx";

let repo: Repo;
let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  localStorage.clear();
  repo = new Repo({ network: [] });
  vi.spyOn(analytics, "trackEvent").mockImplementation(() => undefined);
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  // SAFETY: React uses this optional test-only global to check act boundaries.
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  await repo.shutdown();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function render(onCreated: (result: CreatedPartyResult) => Promise<void>, username?: string) {
  const profile = await getPartyListHandle(repo);

  if (username !== undefined) {
    profile.change((doc) => {
      doc.username = username;
    });
  }

  await documentCache.readAsync(repo, profile.documentId);

  await act(async () =>
    root.render(
      <I18nProvider i18n={initializeI18n("en")}>
        <PwaUIProvider>
          <RepoContext value={repo}>
            <Suspense fallback="Loading">
              <PartyCreationComposer onCreated={onCreated} />
            </Suspense>
          </RepoContext>
        </PwaUIProvider>
      </I18nProvider>,
    ),
  );

  return profile;
}

function getInput(label: string) {
  const input = [...container.querySelectorAll<HTMLInputElement>("input")].find(
    (element) =>
      element.getAttribute("aria-label") === label ||
      (element.labels && [...element.labels].some((labelEl) => labelEl.textContent === label)),
  );

  if (!input) throw new Error(`No input labelled ${label}`);

  return input;
}

async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    // SAFETY: React listens to the native value setter; HTMLInputElement always defines it.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function submit() {
  await act(async () => container.querySelector("form")!.requestSubmit());
}

test("locks the form once the party is saved and only opening it failed", async () => {
  const onCreated = vi
    .fn<(result: CreatedPartyResult) => Promise<void>>()
    .mockRejectedValueOnce(new Error("Navigation failed"))
    .mockResolvedValue(undefined);

  await render(onCreated, "Ana");

  const nameInput = getInput("Party name");

  await type(nameInput, "Lisbon");
  expect(nameInput.disabled).toBe(false);

  await submit();
  await vi.waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));

  // The party is stored; a retry only opens it, so edits would be silently ignored.
  await vi.waitFor(() => expect(getInput("Party name").disabled).toBe(true));
  expect(getInput("Your name").disabled).toBe(true);
  expect(getInput("Add a friend").disabled).toBe(true);

  for (const preset of ["Trip", "Dinner"]) {
    const button = [...container.querySelectorAll("button")].find((element) =>
      element.textContent?.includes(preset),
    );

    expect(button?.disabled).toBe(true);
  }

  const createButton = [...container.querySelectorAll("button")].find(
    (element) => element.textContent === "Create party",
  );

  expect(createButton?.disabled).toBe(false);

  await submit();
  await vi.waitFor(() => expect(onCreated).toHaveBeenCalledTimes(2));
  expect(onCreated.mock.calls[1]![0]).toEqual(onCreated.mock.calls[0]![0]);

  const party = (await repo.find<Party>(onCreated.mock.calls[0]![0].partyId)).doc();

  expect(party.name).toBe("Lisbon");
});

test("requires the creator's name when the profile has none", async () => {
  const onCreated = vi.fn<(result: CreatedPartyResult) => Promise<void>>(async () => undefined);
  const profile = await render(onCreated);
  const creatorInput = getInput("Your name");

  expect(creatorInput.value).toBe("");

  await type(getInput("Party name"), "Lisbon");
  await submit();

  // Everyone in the party sees this name, so the form points at it instead of creating.
  expect(onCreated).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(creatorInput);
  expect(creatorInput.getAttribute("aria-invalid")).toBe("true");
  expect(container.textContent).toContain("A name for the participant is required");
  expect(profile.doc().parties).toEqual({});

  await type(creatorInput, "  Bea ");
  await submit();
  await vi.waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));

  const { partyId, creatorParticipantId } = onCreated.mock.calls[0]![0];
  const party = (await repo.find<Party>(partyId)).doc();

  expect(party.participants[creatorParticipantId]?.name).toBe("Bea");
  // The blank profile keeps the name, so the next party starts with it.
  expect(profile.doc().username).toBe("Bea");
});

test("leaves out a legacy profile name too long to be a participant", async () => {
  const onCreated = vi.fn<(result: CreatedPartyResult) => Promise<void>>(async () => undefined);
  const longName = "d".repeat(60);
  const profile = await render(onCreated, longName);

  expect(getInput("Your name").value).toBe("");

  await type(getInput("Party name"), "Lisbon");
  await submit();
  expect(onCreated).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(getInput("Your name"));

  await type(getInput("Your name"), "Dani");
  await submit();
  await vi.waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));

  const { partyId, creatorParticipantId } = onCreated.mock.calls[0]![0];
  const party = (await repo.find<Party>(partyId)).doc();

  expect(party.participants[creatorParticipantId]?.name).toBe("Dani");
  expect(profile.doc().username).toBe(longName);
});

test("fills in a profile name short enough to be a participant", async () => {
  await render(async () => undefined, "  Ana ");

  expect(getInput("Your name").value).toBe("Ana");
});

test("adds friends typed with commas and the name still typed when creating", async () => {
  const onCreated = vi.fn<(result: CreatedPartyResult) => Promise<void>>(async () => undefined);

  await render(onCreated, "Ana");
  await type(getInput("Party name"), "Flat");
  await type(getInput("Add a friend"), "Ben, Cleo");

  const addButton = container.querySelector<HTMLButtonElement>('button[aria-label="Add friend"]')!;

  await act(async () => addButton.click());

  const added = () =>
    [...container.querySelectorAll('[aria-label="People in this party"] li')].map(
      (item) => item.textContent,
    );

  expect(added()).toEqual(["BBen", "CCleo"]);
  expect(getInput("Add a friend").value).toBe("");

  await act(async () =>
    container.querySelector<HTMLButtonElement>('button[aria-label="Remove Ben"]')!.click(),
  );
  expect(added()).toEqual(["CCleo"]);

  await type(getInput("Add a friend"), "Dani");
  await submit();
  await vi.waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));

  const party = (await repo.find<Party>(onCreated.mock.calls[0]![0].partyId)).doc();

  expect(
    Object.values(party.participants)
      .map(({ name }) => name)
      .sort(),
  ).toEqual(["Ana", "Cleo", "Dani"]);
});

test("adds a description only after opening it", async () => {
  const onCreated = vi.fn<(result: CreatedPartyResult) => Promise<void>>(async () => undefined);

  await render(onCreated, "Ana");
  expect(container.querySelector("textarea")).toBeNull();

  const descriptionRow = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "DescriptionOptional",
  )!;

  await act(async () => descriptionRow.click());

  const textarea = container.querySelector("textarea")!;

  expect(textarea.getAttribute("aria-label")).toBe("Description");
  expect(document.activeElement).toBe(textarea);

  await act(async () => {
    // SAFETY: React listens to the native value setter; HTMLTextAreaElement always defines it.
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
      textarea,
      "Sun and seafood",
    );
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await type(getInput("Party name"), "Lisbon");
  await submit();
  await vi.waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));

  const party = (await repo.find<Party>(onCreated.mock.calls[0]![0].partyId)).doc();

  expect(party.description).toBe("Sun and seafood");
});

test("locks the fields from the first tap while the party is stored and opened", async () => {
  let finishNavigation!: () => void;

  const onCreated = vi.fn<(result: CreatedPartyResult) => Promise<void>>(
    () =>
      new Promise<void>((resolve) => {
        finishNavigation = resolve;
      }),
  );

  await render(onCreated, "Ana");
  await type(getInput("Party name"), "Lisbon");

  expect(getInput("Party name").getAttribute("aria-required")).toBe("true");
  expect(getInput("Your name").getAttribute("aria-required")).toBe("true");

  await act(async () => {
    container.querySelector("form")!.requestSubmit();
  });

  // Locked before storing finishes, not only after: an edit now would be lost.
  for (const label of ["Party name", "Your name", "Add a friend"]) {
    expect(getInput(label).disabled).toBe(true);
  }

  await vi.waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));

  // Still locked while the app moves into the party.
  expect(getInput("Party name").disabled).toBe(true);

  await act(async () => finishNavigation());
});

test("keeps a name left in the add field when retrying a failed save", async () => {
  const onCreated = vi.fn<(result: CreatedPartyResult) => Promise<void>>(async () => undefined);
  const profile = await render(onCreated, "Ana");
  const originalFlush = repo.flush.bind(repo);
  let failOnce = true;

  vi.spyOn(repo, "flush").mockImplementation(async (docIds) => {
    if (failOnce && docIds?.includes(profile.documentId)) {
      failOnce = false;
      throw new Error("Simulated storage error");
    }

    await originalFlush(docIds);
  });

  await type(getInput("Party name"), "Flat");
  await type(getInput("Add a friend"), "Ben");
  await submit();

  // The typed name is now in the list, with the ID it was stored under.
  await vi.waitFor(() => expect(getInput("Party name").disabled).toBe(false));
  expect(getInput("Add a friend").value).toBe("");
  expect(container.querySelector('[aria-label="People in this party"]')?.textContent).toBe("BBen");
  expect(onCreated).not.toHaveBeenCalled();

  await submit();
  await vi.waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));

  const party = (await repo.find<Party>(onCreated.mock.calls[0]![0].partyId)).doc();

  expect(
    Object.values(party.participants)
      .map(({ name }) => name)
      .sort(),
  ).toEqual(["Ana", "Ben"]);
});
