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
import { trackDomTimers } from "#src/lib/testing/trackDomTimers.ts";
import { getPartyListHandle } from "#src/models/partyList.ts";
import type { Party } from "#src/models/party.ts";
import { PwaUIProvider } from "./PwaUIProvider.tsx";
import { PartyCreationComposer, type CreatedPartyResult } from "./PartyCreationComposer.tsx";

let repo: Repo;
let root: Root;
let container: HTMLDivElement;
let clearDomTimers: () => void;

beforeEach(() => {
  localStorage.clear();
  clearDomTimers = trackDomTimers();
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
  clearDomTimers();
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

function getInputs(label: string) {
  return [...container.querySelectorAll<HTMLInputElement>(`input[aria-label="${label}"]`)];
}

/** Friend names in row order, including the empty "Add a friend" row at the end. */
function friendRowValues() {
  return [
    ...container.querySelectorAll<HTMLInputElement>('[aria-label="People in this party"] input'),
  ].map((input) => input.value);
}

async function focus(input: HTMLInputElement) {
  await act(async () => input.focus());
}

async function blur(input: HTMLInputElement) {
  await act(async () => input.blur());
}

async function pressEnter(input: HTMLInputElement) {
  await act(async () => {
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
  });
}

async function storedNames(onCreated: { mock: { calls: [CreatedPartyResult][] } }) {
  const party = (await repo.find<Party>(onCreated.mock.calls[0]![0].partyId)).doc();

  return Object.values(party.participants)
    .map(({ name }) => name)
    .sort();
}

async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    // SAFETY: React listens to the native value setter; HTMLInputElement always defines it.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** Taps "Next", which checks the form and opens the review sheet when it is valid. */
async function submit() {
  await act(async () => container.querySelector("form")!.requestSubmit());
}

function getReviewSheet() {
  return document.querySelector<HTMLElement>('[role="dialog"]');
}

function getConfirmButton() {
  const button = [...(getReviewSheet()?.querySelectorAll("button") ?? [])].find(
    (element) => element.textContent === "Create party",
  );

  if (!button) throw new Error("No Create party button in the review sheet");

  return button;
}

async function confirm() {
  await vi.waitFor(() => expect(getReviewSheet()).not.toBeNull());
  await act(async () => getConfirmButton().click());
}

/** Taps "Next", then "Create party" in the review sheet. */
async function create() {
  await submit();
  await confirm();
}

async function dismissReview() {
  await act(async () => {
    getReviewSheet()!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
  });
  await vi.waitFor(() => expect(getReviewSheet()).toBeNull());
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

  await create();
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

  // The review stays open and cannot be dismissed: "Create party" only retries opening it.
  await vi.waitFor(() => expect(getConfirmButton().disabled).toBe(false));
  await act(async () => {
    getReviewSheet()!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
  });
  expect(getReviewSheet()).not.toBeNull();

  await act(async () => getConfirmButton().click());
  await vi.waitFor(() => expect(onCreated).toHaveBeenCalledTimes(2));
  expect(onCreated.mock.calls[1]![0]).toEqual(onCreated.mock.calls[0]![0]);
  expect(Object.keys((await getPartyListHandle(repo)).doc().parties)).toHaveLength(1);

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
  await create();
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
  await create();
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

test("turns the add row into a friend as soon as a name is typed", async () => {
  const onCreated = vi.fn<(result: CreatedPartyResult) => Promise<void>>(async () => undefined);

  await render(onCreated, "Ana");

  const addInput = getInput("Add a friend");

  await focus(addInput);
  await type(addInput, "B");

  // The same input stays focused and becomes the friend's row; a new add row follows it.
  expect(document.activeElement).toBe(addInput);
  expect(addInput.getAttribute("aria-label")).toBe("Friend name");
  expect(friendRowValues()).toEqual(["B", ""]);
  expect(getInputs("Add a friend")).toHaveLength(1);
  expect(container.querySelector('button[aria-label="Remove B"]')).not.toBeNull();

  await type(addInput, "Ben");
  expect(friendRowValues()).toEqual(["Ben", ""]);
  expect(document.activeElement).toBe(addInput);

  await type(getInput("Party name"), "Flat");
  await create();
  await vi.waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
  expect(await storedNames(onCreated)).toEqual(["Ana", "Ben"]);
});

test("moves to the next add row when pressing Enter on a friend", async () => {
  await render(async () => undefined, "Ana");

  const firstInput = getInput("Add a friend");

  await focus(firstInput);
  await type(firstInput, "Ben");
  await pressEnter(firstInput);

  const nextInput = getInput("Add a friend");

  expect(nextInput).not.toBe(firstInput);
  expect(document.activeElement).toBe(nextInput);

  await type(nextInput, "Cleo");
  await pressEnter(nextInput);
  expect(friendRowValues()).toEqual(["Ben", "Cleo", ""]);
  expect(document.activeElement).toBe(getInput("Add a friend"));
});

test("edits and removes friends in place before creating", async () => {
  const onCreated = vi.fn<(result: CreatedPartyResult) => Promise<void>>(async () => undefined);

  await render(onCreated, "Ana");
  await type(getInput("Add a friend"), "Ben");
  await type(getInput("Add a friend"), "Cleo");
  await type(getInput("Add a friend"), "Dani");

  const [ben] = getInputs("Friend name");

  await type(ben!, "Benjamin");
  await act(async () =>
    container.querySelector<HTMLButtonElement>('button[aria-label="Remove Cleo"]')!.click(),
  );
  expect(friendRowValues()).toEqual(["Benjamin", "Dani", ""]);

  await type(getInput("Party name"), "Flat");
  await create();
  await vi.waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
  expect(await storedNames(onCreated)).toEqual(["Ana", "Benjamin", "Dani"]);
});

test("splits pasted comma-separated names into separate rows", async () => {
  const onCreated = vi.fn<(result: CreatedPartyResult) => Promise<void>>(async () => undefined);

  await render(onCreated, "Ana");

  const addInput = getInput("Add a friend");

  await focus(addInput);
  await type(addInput, "Blair, Casey");

  expect(friendRowValues()).toEqual(["Blair", "Casey", ""]);
  // The caret follows the last pasted name, so typing goes on there.
  expect(document.activeElement).toBe(getInputs("Friend name")[1]);

  await type(getInput("Add a friend"), "Dev,");
  expect(friendRowValues()).toEqual(["Blair", "Casey", "Dev", ""]);
  // A trailing comma ends the name and moves on to the next row.
  expect(document.activeElement).toBe(getInput("Add a friend"));

  await type(getInput("Party name"), "Flat");
  await create();
  await vi.waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
  expect(await storedNames(onCreated)).toEqual(["Ana", "Blair", "Casey", "Dev"]);
});

test("pastes lines into the selected text and keeps the following friends in place", async () => {
  await render(async () => undefined, "Ana");
  await type(getInput("Add a friend"), "B---o, Dani");

  const [first, dani] = getInputs("Friend name");

  await focus(first!);
  first!.setSelectionRange(1, 4);

  const paste = new Event("paste", { bubbles: true, cancelable: true });

  Object.defineProperty(paste, "clipboardData", {
    value: { getData: (format: string) => (format === "text/plain" ? "en, Casey\r\n\nCle" : "") },
  });
  await act(async () => {
    first!.dispatchEvent(paste);
  });

  expect(paste.defaultPrevented).toBe(true);
  expect(friendRowValues()).toEqual(["Ben", "Casey", "Cleo", "Dani", ""]);

  const friends = getInputs("Friend name");

  expect(friends[0]).toBe(first);
  expect(friends[3]).toBe(dani);
  expect(document.activeElement).toBe(friends[2]);
  expect(friends[2]!.selectionStart).toBe("Cleo".length);
});

test("waits for composition to end before splitting names or advancing on Enter", async () => {
  await render(async () => undefined, "Ana");

  const input = getInput("Add a friend");

  await focus(input);
  await act(async () => {
    input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
  });
  await type(input, "Ben, Cleo");
  await act(async () => {
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true }),
    );
  });

  expect(friendRowValues()).toEqual(["Ben, Cleo", ""]);
  expect(document.activeElement).toBe(input);

  await act(async () => {
    input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
  });

  expect(friendRowValues()).toEqual(["Ben", "Cleo", ""]);
  expect(document.activeElement).toBe(getInputs("Friend name")[1]);
});

test("focuses a newly split invalid name when submitting before composition ends", async () => {
  await render(async () => undefined, "Ana");
  await type(getInput("Party name"), "Flat");

  const input = getInput("Add a friend");
  const longName = "c".repeat(51);

  await focus(input);
  await act(async () => {
    input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
  });
  await type(input, `Ben, ${longName}`);
  await submit();

  expect(friendRowValues()).toEqual(["Ben", longName, ""]);
  expect(getReviewSheet()).toBeNull();

  const invalid = getInputs("Friend name")[1];

  expect(document.activeElement).toBe(invalid);
  expect(invalid!.getAttribute("aria-invalid")).toBe("true");
});

test("drops a friend row cleared and left empty", async () => {
  await render(async () => undefined, "Ana");
  await type(getInput("Add a friend"), "Ben");
  await type(getInput("Add a friend"), "Cleo");

  const [ben, cleo] = getInputs("Friend name");

  // Clearing a row keeps it while it is being edited, hides its remove button from Tab
  // order, and lets Enter advance to the next row cleanly.
  await focus(ben!);
  await type(ben!, "");
  expect(friendRowValues()).toEqual(["", "Cleo", ""]);
  expect(document.activeElement).toBe(ben);
  expect(ben!.closest("li")!.querySelector("button")).toBeNull();

  await act(async () => {
    ben!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  expect(document.activeElement).toBe(cleo);
  expect(friendRowValues()).toEqual(["Cleo", ""]);

  // Clearing the last friend leaves a single empty row to add the next one.
  await focus(cleo!);
  await type(cleo!, "");
  expect(friendRowValues()).toEqual(["", ""]);

  await blur(cleo!);
  expect(friendRowValues()).toEqual([""]);
  expect(getInputs("Add a friend")).toHaveLength(1);
});

test("typing a comma after an earlier friend inserts a new row instead of editing the next friend", async () => {
  await render(async () => undefined, "Ana");
  await type(getInput("Add a friend"), "Ben");
  await type(getInput("Add a friend"), "Cleo");

  const [ben, cleo] = getInputs("Friend name");

  await focus(ben!);
  await type(ben!, "Ben,");

  // Focus lands on a fresh empty row inserted before Cleo, never on Cleo.
  const [, inserted] = getInputs("Friend name");

  expect(inserted).toBeDefined();
  expect(inserted).not.toBe(cleo);
  expect(document.activeElement).toBe(inserted);
  expect(inserted!.value).toBe("");

  await type(inserted!, "Dani");
  expect(friendRowValues()).toEqual(["Ben", "Dani", "Cleo", ""]);
});

test("shows an overlong friend name on its row and does not create the party", async () => {
  const onCreated = vi.fn<(result: CreatedPartyResult) => Promise<void>>(async () => undefined);
  const profile = await render(onCreated, "Ana");

  await type(getInput("Party name"), "Flat");
  await type(getInput("Add a friend"), "Ben");
  await type(getInput("Add a friend"), "c".repeat(51));
  await submit();

  const [ben, overlong] = getInputs("Friend name");

  expect(onCreated).not.toHaveBeenCalled();
  expect(profile.doc().parties).toEqual({});
  expect(document.activeElement).toBe(overlong);
  expect(overlong!.getAttribute("aria-invalid")).toBe("true");
  expect(ben!.getAttribute("aria-invalid")).toBeNull();
  expect(overlong!.closest("li")!.textContent).toContain("50");

  await type(overlong!, "Cleo");
  expect(overlong!.getAttribute("aria-invalid")).toBeNull();

  await create();
  await vi.waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
  expect(await storedNames(onCreated)).toEqual(["Ana", "Ben", "Cleo"]);
});

test("shows an overlong friend name once the row is left", async () => {
  await render(async () => undefined, "Ana");

  const addInput = getInput("Add a friend");

  await focus(addInput);
  await type(addInput, "c".repeat(51));
  expect(addInput.getAttribute("aria-invalid")).toBeNull();

  await blur(addInput);
  expect(addInput.getAttribute("aria-invalid")).toBe("true");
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
  await create();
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

  await submit();
  await vi.waitFor(() => expect(getReviewSheet()).not.toBeNull());

  // A second tap before the first settles does not create a second party.
  await act(async () => {
    getConfirmButton().click();
    getConfirmButton().click();
  });

  // Locked before storing finishes, not only after: an edit now would be lost.
  for (const label of ["Party name", "Your name", "Add a friend"]) {
    expect(getInput(label).disabled).toBe(true);
  }

  await vi.waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));

  // Still locked while the app moves into the party, and the review cannot be dismissed.
  expect(getInput("Party name").disabled).toBe(true);
  await act(async () => {
    getReviewSheet()!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
  });
  expect(getReviewSheet()).not.toBeNull();
  expect(Object.keys((await getPartyListHandle(repo)).doc().parties)).toHaveLength(1);

  await act(async () => finishNavigation());
});

test("keeps the friends and their IDs when retrying a failed save", async () => {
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
  await create();

  await vi.waitFor(() => expect(getInput("Party name").disabled).toBe(false));
  expect(friendRowValues()).toEqual(["Ben", ""]);
  expect(onCreated).not.toHaveBeenCalled();
  // The review stays open, so "Create party" can be tapped again.
  expect(getConfirmButton().disabled).toBe(false);

  const randomUUID = vi.spyOn(crypto, "randomUUID");

  await act(async () => getConfirmButton().click());
  await vi.waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
  expect(await storedNames(onCreated)).toEqual(["Ana", "Ben"]);

  // Ben keeps the ID his row got when typed, so the retry stores the same participant.
  const party = (await repo.find<Party>(onCreated.mock.calls[0]![0].partyId)).doc();
  const ben = Object.values(party.participants).find(({ name }) => name === "Ben")!;

  expect(ben.id).toEqual(expect.any(String));
  expect(randomUUID.mock.results.map(({ value }) => value)).not.toContain(ben.id);
});

test("moves from your name to the first friend on Enter without creating", async () => {
  const onCreated = vi.fn<(result: CreatedPartyResult) => Promise<void>>(async () => undefined);
  const profile = await render(onCreated, "Ana");

  await type(getInput("Party name"), "Lisbon");

  const creatorInput = getInput("Your name");

  expect(creatorInput.getAttribute("enterkeyhint")).toBe("next");

  await focus(creatorInput);
  await pressEnter(creatorInput);

  expect(document.activeElement).toBe(getInput("Add a friend"));
  expect(getReviewSheet()).toBeNull();
  expect(onCreated).not.toHaveBeenCalled();
  expect(profile.doc().parties).toEqual({});
});

test("does not open the review while a field is invalid", async () => {
  const onCreated = vi.fn<(result: CreatedPartyResult) => Promise<void>>(async () => undefined);

  await render(onCreated, "Ana");
  await submit();

  expect(document.activeElement).toBe(getInput("Party name"));
  expect(container.textContent).toContain("Title is required");
  expect(getReviewSheet()).toBeNull();

  await type(getInput("Party name"), "Lisbon");
  await type(getInput("Add a friend"), "c".repeat(51));
  await submit();

  expect(document.activeElement).toBe(getInputs("Friend name")[0]);
  expect(getReviewSheet()).toBeNull();
  expect(onCreated).not.toHaveBeenCalled();
});

test("reviews the party before creating it", async () => {
  const onCreated = vi.fn<(result: CreatedPartyResult) => Promise<void>>(async () => undefined);

  await render(onCreated, "Ana");

  const dinner = [...container.querySelectorAll("button")].find((button) =>
    button.textContent?.includes("Dinner"),
  )!;

  await act(async () => dinner.click());
  await type(getInput("Party name"), "Lisbon");

  const descriptionRow = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "DescriptionOptional",
  )!;

  await act(async () => descriptionRow.click());
  await act(async () => {
    const textarea = container.querySelector("textarea")!;

    // SAFETY: React listens to the native value setter; HTMLTextAreaElement always defines it.
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
      textarea,
      "Sun and seafood",
    );
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await type(getInput("Add a friend"), "Ben");
  await submit();
  await vi.waitFor(() => expect(getReviewSheet()).not.toBeNull());

  const sheet = getReviewSheet()!;

  expect(sheet.textContent).toContain("Review party");
  expect(sheet.textContent).toContain(
    "Currency can't be changed later. You can update everything else in party settings.",
  );
  expect(sheet.textContent).toContain("🍕");
  const symbolNode = [...sheet.querySelectorAll("span")].find((span) => span.textContent === "🍕");
  expect(symbolNode?.getAttribute("aria-hidden")).toBeNull();
  expect(sheet.textContent).toContain("Lisbon");
  expect(sheet.textContent).toContain("Sun and seafood");
  expect(sheet.textContent).toContain("Currency");
  expect(
    [...sheet.querySelectorAll('[aria-label="Party members"] li')].map((li) => li.textContent),
  ).toEqual(["AnaYou", "Ben"]); // Name and the "You" badge.
  expect(sheet.textContent).not.toContain("Just you for now");
  expect(onCreated).not.toHaveBeenCalled();
});

test("notes when only you are in the party", async () => {
  await render(async () => undefined, "Ana");
  await type(getInput("Party name"), "Solo");
  await submit();
  await vi.waitFor(() => expect(getReviewSheet()).not.toBeNull());

  expect(getReviewSheet()!.textContent).toContain("Just you for now. Invite friends anytime.");
});

test("goes back to edit from the review and shows the changes when reopened", async () => {
  const onCreated = vi.fn<(result: CreatedPartyResult) => Promise<void>>(async () => undefined);

  await render(onCreated, "Ana");
  await type(getInput("Party name"), "Lisbon");
  await submit();
  await vi.waitFor(() => expect(getReviewSheet()).not.toBeNull());
  expect(getReviewSheet()!.textContent).toContain("Lisbon");

  await dismissReview();
  expect(onCreated).not.toHaveBeenCalled();

  await type(getInput("Party name"), "Porto");
  await type(getInput("Add a friend"), "Cleo");
  await submit();
  await vi.waitFor(() => expect(getReviewSheet()).not.toBeNull());
  expect(getReviewSheet()!.textContent).toContain("Porto");
  expect(getReviewSheet()!.textContent).toContain("Cleo");

  await confirm();
  await vi.waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
  expect(await storedNames(onCreated)).toEqual(["Ana", "Cleo"]);
});

test("updates the same pending party after a failed save, edits, and a new review", async () => {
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
  await create();
  await vi.waitFor(() => expect(getConfirmButton().disabled).toBe(false));
  expect(onCreated).not.toHaveBeenCalled();

  // The failed save unlocks the review, so it can be dismissed to edit the party.
  await dismissReview();
  expect(getInput("Party name").disabled).toBe(false);

  await type(getInput("Party name"), "Flatmates");
  await create();
  await vi.waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));

  const { partyId } = onCreated.mock.calls[0]![0];
  const party = (await repo.find<Party>(partyId)).doc();

  expect(party.name).toBe("Flatmates");
  expect(await storedNames(onCreated)).toEqual(["Ana", "Ben"]);
  expect(Object.keys(profile.doc().parties)).toEqual([partyId]);
});

test("ignores Create party once review dismissal starts", async () => {
  const onCreated = vi.fn<(result: CreatedPartyResult) => Promise<void>>(async () => undefined);
  const profile = await render(onCreated, "Ana");

  await type(getInput("Party name"), "Lisbon");
  await submit();
  await vi.waitFor(() => expect(getReviewSheet()).not.toBeNull());

  const sheet = getReviewSheet()!;
  const confirmButton = getConfirmButton();

  await act(async () => {
    sheet.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    confirmButton.click();
  });

  await vi.waitFor(() => expect(getReviewSheet()).toBeNull());
  expect(onCreated).not.toHaveBeenCalled();
  expect(profile.doc().parties).toEqual({});
});
