import { trackUntouchedValues } from "#src/routes/party_.$partyId.settings/-components/trackUntouchedValues.ts";
import { save, getObjectId } from "@automerge/automerge";
import {
  editSessionDuration,
  timelineRefs,
  type PartyTimelineChunk,
} from "#src/models/timeline.ts";
import { beforeEach, describe, expect, test, vi } from "vite-plus/test";
import { Repo } from "@automerge/automerge-repo";
import type { DocumentId, StorageAdapterInterface } from "@automerge/automerge-repo/slim";
import {
  calculateBalancesByParticipant,
  calculateExpenseHash,
  createSettlementExpense,
  decodeExpenseId,
  simplifyBalanceTransactions,
  type Expense,
} from "#src/models/expense.ts";
import type { Party, PartyExpenseChunk, PartyParticipant } from "#src/models/party.ts";
import {
  getExpenseTemplateEditorValues,
  getExpenseTemplateFromEditorValues,
  resolveExpenseTemplateValues,
  type ExpenseTemplate,
} from "#src/models/expenseTemplate.ts";
import {
  getExpenseEditorDraftValues,
  setExpenseEditorCurrencyAmount,
  setExpenseEditorCurrency,
  getExpenseEditorCurrencyAmount,
  getExpenseEditorStoredValues,
} from "#src/lib/expenseEditorCurrency.ts";
import { FormApi } from "@tanstack/react-form";
import type { ExpenseEditorFormValues } from "#src/components/ExpenseEditor.tsx";
import {
  applyExpenseEditDraftChange,
  createExpenseFromEditValues,
  getExpenseEditSession,
  getExpenseEditValues,
} from "#src/routes/party_.$partyId.expense.$expenseId_.edit/-expenseEditValues.ts";
import { applyReceiptSuggestions } from "#src/lib/receiptSuggestionEdits.ts";
import { getReceiptDraftValues, getReceiptSuggestions } from "#src/lib/receiptSuggestions.ts";
import type { Receipt } from "#src/lib/api/receiptContract.ts";
import { convertToUnits } from "#src/lib/expenses.ts";
import { getExpenseConversionFields } from "#src/lib/currencyConversion.ts";
import { getDuplicateExpenseLink, loadDuplicateExpense } from "#src/lib/duplicateExpense.ts";
import { createExpenseFromEditorValues } from "#src/lib/expenseEditor.ts";
import { createDeferred } from "#src/lib/testing/createDeferred.ts";
import { createMemoryStorage } from "#src/lib/testing/memoryStorage.ts";
import { openSnapshot, withHeldWrite } from "#src/lib/testing/persistence.ts";

const appWorkerMock = vi.hoisted(() => ({
  recalculateBalances: vi.fn<(partyId: Party["id"]) => Promise<boolean>>(),
}));

import { createPartyHelperFactory } from "./useParty.ts";

let getPartyHelpers = createPartyHelperFactory(appWorkerMock);

describe("getPartyHelpers", () => {
  beforeEach(() => {
    appWorkerMock.recalculateBalances.mockReset();
    getPartyHelpers = createPartyHelperFactory(appWorkerMock);
  });

  test.each(["plain", "foreign"] as const)(
    "duplicates a saved %s expense independently of its live draft",
    async (kind) => {
      const { helpers, partyHandle, repo } = createPartyHelpers();
      appWorkerMock.recalculateBalances.mockResolvedValue(true);

      try {
        const input = createExpenseInput();

        if (kind === "foreign") {
          input.originalAmount = { amount: 1250, currency: "USD" };
          input.exchangeRate = 0.8;
          input.shares = {
            alice: { type: "exact", value: 400, originalAmount: 500 },
            bob: { type: "divide", value: 2, originalAmount: 750 },
          };
          input.photos = [repo.create({}).documentId];
        }

        const source = await helpers.addExpenseToParty(input);
        const chunk = await repo.find<PartyExpenseChunk>(decodeExpenseId(source.id).chunkId);
        const saved = getExpenseEditValues(chunk.doc().expenses[0]);
        applyExpenseEditDraftChange(
          chunk,
          source.id,
          saved,
          { ...saved, name: "Unsaved" },
          new Date(),
          "bob",
        );
        const original = chunk.doc().expenses[0];
        const before = Date.now();
        const defaults = await loadDuplicateExpense(repo, partyHandle.doc(), source.id);
        expect(defaults).toBeDefined();

        if (!defaults) throw new Error("Missing duplicate");
        expect(defaults.name).toBe(input.name);
        expect(defaults.paidAt.getTime()).toBeGreaterThanOrEqual(before);
        const form = new FormApi({ defaultValues: getExpenseEditorDraftValues(defaults) });
        const unmount = form.mount();

        try {
          form.setFieldValue("name", "Another lunch");
          const values = getExpenseEditorStoredValues(form.state.values, defaults);
          const copy = await helpers.addExpenseToParty(createExpenseFromEditorValues(values));
          const persisted = chunk.doc().expenses.find((expense) => expense.id === copy.id)!;
          expect(copy.id).not.toBe(source.id);
          expect(persisted).toEqual({
            ...input,
            id: copy.id,
            __hash: calculateExpenseHash(persisted),
            name: "Another lunch",
            paidAt: defaults.paidAt,
          });
          expect(chunk.doc().expenses.find((expense) => expense.id === source.id)).toEqual(
            original,
          );
          expect(original.__editCopy?.name).toBe("Unsaved");
        } finally {
          unmount();
        }
      } finally {
        await repo.shutdown();
      }
    },
  );

  test("does not duplicate missing expenses, debt transfers or multiple payers as single-payer expenses", async () => {
    const { helpers, partyHandle, repo } = createPartyHelpers();
    appWorkerMock.recalculateBalances.mockResolvedValue(true);

    try {
      const transfer = await helpers.addExpenseToParty({
        ...createExpenseInput(),
        isTransfer: true,
      });

      const shared = await helpers.addExpenseToParty({
        ...createExpenseInput(),
        paidBy: { alice: 500, bob: 500 },
      });

      const party = partyHandle.doc();

      for (const expense of [transfer, shared]) {
        expect(getDuplicateExpenseLink(party.id, expense)).toBeUndefined();
        expect(await loadDuplicateExpense(repo, party, expense.id)).toBeUndefined();
      }

      expect(await loadDuplicateExpense(repo, party, "missing")).toBeUndefined();
    } finally {
      await repo.shutdown();
    }
  });

  test("schedules balance recalculation after expense mutations", async () => {
    const firstRecalculation = createDeferred<boolean>();
    const { helpers, partyHandle } = createPartyHelpers();

    appWorkerMock.recalculateBalances
      .mockReturnValueOnce(firstRecalculation.promise)
      .mockResolvedValue(true);

    const expense = await helpers.addExpenseToParty(createExpenseInput());

    expect(appWorkerMock.recalculateBalances).toHaveBeenCalledOnce();
    expect(appWorkerMock.recalculateBalances).toHaveBeenCalledWith(partyHandle.documentId);

    await helpers.updateExpense({
      ...expense,
      name: "Updated lunch",
    });
    await helpers.removeExpense(expense.id);

    expect(appWorkerMock.recalculateBalances).toHaveBeenCalledOnce();

    firstRecalculation.resolve(true);
    await flushPromises();

    expect(appWorkerMock.recalculateBalances).toHaveBeenCalledTimes(2);
    expect(appWorkerMock.recalculateBalances).toHaveBeenLastCalledWith(partyHandle.documentId);
  });

  test("shares scheduled balance recalculation state between helper instances", async () => {
    const firstRecalculation = createDeferred<boolean>();
    const { helpers, partyHandle, repo } = createPartyHelpers();
    const secondHelpers = getPartyHelpers(repo, partyHandle);

    appWorkerMock.recalculateBalances
      .mockReturnValueOnce(firstRecalculation.promise)
      .mockResolvedValue(true);

    const expense = await helpers.addExpenseToParty(createExpenseInput());

    expect(appWorkerMock.recalculateBalances).toHaveBeenCalledOnce();
    expect(appWorkerMock.recalculateBalances).toHaveBeenCalledWith(partyHandle.documentId);

    await secondHelpers.updateExpense({
      ...expense,
      name: "Updated from another helper",
    });

    expect(appWorkerMock.recalculateBalances).toHaveBeenCalledOnce();

    firstRecalculation.resolve(true);
    await flushPromises();

    expect(appWorkerMock.recalculateBalances).toHaveBeenCalledTimes(2);
    expect(appWorkerMock.recalculateBalances).toHaveBeenLastCalledWith(partyHandle.documentId);
  });

  test("updates party details without replacing participants", async () => {
    const { helpers, partyHandle } = createPartyHelpers();
    const originalParticipants = structuredClone(partyHandle.doc().participants);

    await helpers.updateDetails({
      name: "Updated party",
      symbol: "🏕️",
      description: "Updated description",
    });

    expect(partyHandle.doc()).toMatchObject({
      name: "Updated party",
      symbol: "🏕️",
      description: "Updated description",
      participants: originalParticipants,
    });
  });

  test("saving details preserves sync after editing and compares against the last untouched form", async ({
    onTestFinished,
  }) => {
    const { helpers, partyHandle, repo } = createPartyHelpers();
    onTestFinished(() => repo.shutdown());

    function readDetails() {
      const { name, description, symbol } = partyHandle.doc();

      return { name, description, symbol: symbol ?? "🎉" };
    }

    const original = readDetails();
    const form = new FormApi({ defaultValues: original });
    const unmount = form.mount();
    let baseline = original;

    const stop = trackUntouchedValues(form, (values) => {
      baseline = values;
    });

    partyHandle.change((doc) => {
      doc.name = "Synced trip";
    });
    form.update({ defaultValues: readDetails() });
    form.setFieldValue("name", original.name);
    form.setFieldValue("description", "Temporary draft");
    form.setFieldValue("description", original.description);
    partyHandle.change((doc) => {
      doc.symbol = "🌊";
      doc.description = "From another device";
    });
    form.update({ defaultValues: readDetails() });
    await helpers.updateDetails(form.state.values, baseline);
    expect(readDetails()).toEqual({
      name: original.name,
      symbol: "🌊",
      description: "From another device",
    });
    stop();
    unmount();
  });

  test("retrying a reverted name preserves a symbol synced before the failed save", async ({
    onTestFinished,
  }) => {
    const storage = createMemoryStorage();
    const { helpers, partyHandle, repo } = createPartyHelpers(storage);
    onTestFinished(() => repo.shutdown());
    await repo.flush([partyHandle.documentId]);

    const { name, description, symbol } = partyHandle.doc();
    const original = { name, description, symbol };
    const draft = { ...original, name: "First attempt" };
    let baseline = original;

    partyHandle.change((doc) => {
      doc.symbol = "🌊";
    });

    const failure = vi.spyOn(storage, "save").mockRejectedValue(new Error("Storage full"));

    try {
      await expect(
        helpers.updateDetails(draft, baseline, () => {
          baseline = draft;
        }),
      ).rejects.toThrow("Storage full");
    } finally {
      failure.mockRestore();
    }

    expect(partyHandle.doc().name).toBe(draft.name);
    await helpers.updateDetails({ ...original, description: "Second attempt" }, baseline);

    const reopened = openSnapshot(storage, onTestFinished);
    const persisted = await reopened.find<Party>(partyHandle.documentId);

    expect(persisted.doc()).toMatchObject({ name, description: "Second attempt", symbol: "🌊" });
  });

  test("acknowledges updated details only after storage can reopen them", async ({
    onTestFinished,
  }) => {
    const storage = createMemoryStorage();
    const { helpers, partyHandle, repo } = createPartyHelpers(storage);
    onTestFinished(() => repo.shutdown());
    await repo.flush([partyHandle.documentId]);
    const original = partyHandle.doc();
    await withHeldWrite({
      storage,
      documentId: partyHandle.documentId,
      save: () =>
        helpers.updateDetails({
          name: "Durable party",
          symbol: "🏕️",
          description: "Saved details",
        }),
      async whileHeld() {
        const during = openSnapshot(storage, onTestFinished);
        expect((await during.find<Party>(partyHandle.documentId)).doc()).toEqual(original);
      },
    });

    const reopened = openSnapshot(storage, onTestFinished);
    const persisted = await reopened.find<Party>(partyHandle.documentId);
    expect(persisted.doc()).toMatchObject({
      name: "Durable party",
      symbol: "🏕️",
      description: "Saved details",
    });
  });

  test("updates participants without replacing party details", async () => {
    const { helpers, partyHandle } = createPartyHelpers();

    const originalDetails = {
      name: partyHandle.doc().name,
      symbol: partyHandle.doc().symbol,
      description: partyHandle.doc().description,
    };

    const participants = {
      charlie: createParticipant("charlie", "Charlie"),
    };

    await helpers.updateParticipants({ added: Object.values(participants) });

    expect(partyHandle.doc()).toMatchObject(originalDetails);
    expect(partyHandle.doc().participants.charlie).toEqual(participants.charlie);
  });

  test("renames, archives, and restores participants in place without removing others", async () => {
    const { helpers, partyHandle } = createPartyHelpers();

    helpers.setParticipantDetails("bob", { phone: "+34600000000" });

    // A stale form copy of Bob without his phone must not erase it.
    await helpers.updateParticipants({
      updated: {
        alice: { name: "Alicia", isArchived: true },
        bob: { name: "Bob" },
      },
    });

    expect(partyHandle.doc().participants.alice).toMatchObject({
      name: "Alicia",
      isArchived: true,
    });
    expect(partyHandle.doc().participants.bob).toMatchObject({
      name: "Bob",
      phone: "+34600000000",
    });

    // Participants missing from the changes, such as someone who just joined, are kept.
    await helpers.updateParticipants({ updated: { alice: { isArchived: false } } });

    expect(partyHandle.doc().participants.alice?.isArchived).toBeUndefined();
    expect(Object.keys(partyHandle.doc().participants).sort()).toEqual(["alice", "bob"]);
  });

  test("saves names without surrounding spaces and ignores a change that only adds them", async ({
    onTestFinished,
  }) => {
    const { helpers, partyHandle, repo } = createPartyHelpers();
    onTestFinished(() => repo.shutdown());

    await helpers.updateParticipants({
      added: [createParticipant("carol", " Carol ")],
      updated: { alice: { name: " Alicia\t" }, bob: { name: "Bob " } },
    });

    const names = Object.values(partyHandle.doc().participants).map(({ name }) => name);
    expect(names).toEqual(["Alicia", "Bob", "Carol"]);

    const chunks = await Promise.all(
      timelineRefs(partyHandle.doc()).map(({ chunkId }) => repo.find<PartyTimelineChunk>(chunkId)),
    );

    const events = chunks.flatMap((chunk) => chunk.doc().entries);
    expect(events).toMatchObject([
      { type: "participant.renamed", name: "Alicia", previousName: "Alice" },
      { type: "participant.added", name: "Carol" },
    ]);
  });

  test("rejects pasted names that collide with each other or an existing participant", async ({
    onTestFinished,
  }) => {
    const { helpers, partyHandle, repo } = createPartyHelpers();
    onTestFinished(() => repo.shutdown());
    const before = partyHandle.doc();

    for (const added of [
      [createParticipant("c", "Sam Lee"), createParticipant("d", " sám-LEE ")],
      [createParticipant("c", "Carol"), createParticipant("d", " BOB ")],
    ]) {
      const issue = await helpers.updateParticipants({
        added,
        updated: { alice: { name: "Allie" } },
      });

      expect(issue).toMatchObject({ code: "duplicate-name" });
      expect(partyHandle.doc()).toEqual(before);
    }
  });

  test("checks renamed participants against the final list, allowing a name swap", async ({
    onTestFinished,
  }) => {
    const { helpers, partyHandle, repo } = createPartyHelpers();
    onTestFinished(() => repo.shutdown());

    expect(await helpers.updateParticipants({ updated: { bob: { name: "Alicé" } } })).toEqual({
      code: "duplicate-name",
      name: "Alicé",
    });
    expect(partyHandle.doc().participants.bob?.name).toBe("Bob");

    await helpers.updateParticipants({
      updated: { alice: { name: "Bob" }, bob: { name: "Alice" } },
    });
    expect(partyHandle.doc().participants).toMatchObject({
      alice: { name: "Bob" },
      bob: { name: "Alice" },
    });
  });

  test("allows unrelated edits to legacy namesakes but requires a distinct name on restore", async ({
    onTestFinished,
  }) => {
    const { helpers, partyHandle, repo } = createPartyHelpers();
    onTestFinished(() => repo.shutdown());
    partyHandle.change((doc) => {
      doc.participants.bob!.name = "Alice";
    });

    await helpers.updateParticipants({ added: [createParticipant("carol", "Carol")] });
    expect(partyHandle.doc().participants.carol?.name).toBe("Carol");
    await helpers.updateParticipants({ updated: { bob: { isArchived: true } } });

    expect(
      await helpers.updateParticipants({ updated: { bob: { isArchived: false } } }),
    ).toMatchObject({
      code: "duplicate-name",
    });
    expect(partyHandle.doc().participants.bob?.isArchived).toBe(true);

    await helpers.updateParticipants({ updated: { bob: { name: "Alice B", isArchived: false } } });
    expect(partyHandle.doc().participants.bob).toEqual({ id: "bob", name: "Alice B" });
  });

  test("uses synced names and archives before applying any pending edits", async ({
    onTestFinished,
  }) => {
    const { helpers, partyHandle, repo } = createPartyHelpers();
    onTestFinished(() => repo.shutdown());
    const peer = new Repo({ network: [] });
    onTestFinished(() => peer.shutdown());
    const other = peer.clone(partyHandle);
    const archiveAlice = { updated: { alice: { isArchived: true } } };

    other.change((doc) => {
      doc.participants.bob!.isArchived = true;
      doc.participants.bob!.name = "Robert";
    });
    partyHandle.merge(other);
    const synced = partyHandle.doc();

    expect(await helpers.updateParticipants(archiveAlice)).toEqual({
      code: "no-active-participants",
    });
    expect(
      await helpers.updateParticipants({ added: [createParticipant("new", "Robert")] }),
    ).toMatchObject({
      code: "duplicate-name",
    });
    expect(partyHandle.doc()).toEqual(synced);

    await helpers.updateParticipants({
      ...archiveAlice,
      added: [createParticipant("new", "Alex")],
    });
    expect(partyHandle.doc().participants.alice?.isArchived).toBe(true);
    expect(partyHandle.doc().participants.new?.name).toBe("Alex");
  });

  test("never brings back someone removed meanwhile when saving a rename of them", async () => {
    const { helpers, partyHandle } = createPartyHelpers();

    // Another device removed Bob while the form still showed him.
    partyHandle.change((doc) => {
      delete doc.participants.bob;
    });

    await helpers.updateParticipants({
      added: [createParticipant("carol", "Carol")],
      updated: { bob: { name: "Robert", isArchived: true } },
    });

    expect(partyHandle.doc().participants.bob).toBeUndefined();
    expect(partyHandle.doc().participants.carol).toEqual(createParticipant("carol", "Carol"));
  });

  test("stores the default-template shortcut as a per-participant preference", () => {
    const { helpers, partyHandle } = createPartyHelpers();

    helpers.setParticipantDetails("alice", {
      alwaysUseDefaultExpenseTemplate: true,
    });

    expect(partyHandle.doc().participants.alice?.alwaysUseDefaultExpenseTemplate).toBe(true);
    expect(partyHandle.doc().participants.bob?.alwaysUseDefaultExpenseTemplate).toBeUndefined();
  });

  test("shares and removes receiving methods for only the selected participant", () => {
    const { helpers, partyHandle } = createPartyHelpers();
    helpers.setParticipantDetails("alice", {
      phone: "+34612345678",
      paymentMethods: {
        bizum: "+34612345678",
        paypal: "https://paypal.me/Alice123",
        other: "Wise: alice@example.com",
      },
    });
    expect(partyHandle.doc().participants.alice?.paymentMethods).toEqual({
      bizum: "+34612345678",
      paypal: "https://paypal.me/Alice123",
      other: "Wise: alice@example.com",
    });
    expect(partyHandle.doc().participants.bob?.paymentMethods).toBeUndefined();

    helpers.setParticipantDetails("alice", { phone: "", paymentMethods: {} });
    expect(partyHandle.doc().participants.alice?.paymentMethods).toEqual({});
    expect(partyHandle.doc().participants.alice?.name).toBe("Alice");
  });

  test("clears the default when deleting its expense template", () => {
    const { helpers, partyHandle } = createPartyHelpers();
    const template = createExpenseTemplate("groceries");

    helpers.saveExpenseTemplate(template);
    helpers.setDefaultExpenseTemplate(template.id);
    helpers.deleteExpenseTemplate(template.id);

    expect(partyHandle.doc().expenseTemplates).toEqual({});
    expect(partyHandle.doc().defaultExpenseTemplateId).toBeUndefined();
  });

  test("selects a custom default when blank templates are disabled", () => {
    const { helpers, partyHandle } = createPartyHelpers();
    const groceries = createExpenseTemplate("groceries");
    const dinner = createExpenseTemplate("dinner");

    helpers.saveExpenseTemplate(groceries);
    helpers.saveExpenseTemplate(dinner);
    helpers.setOnlyUseCustomExpenseTemplates(true, groceries.id);

    expect(partyHandle.doc().onlyUseCustomExpenseTemplates).toBe(true);
    expect(partyHandle.doc().defaultExpenseTemplateId).toBe(groceries.id);
  });

  test("selects the first remaining default when deleting the custom-only default", () => {
    const { helpers, partyHandle } = createPartyHelpers();
    const groceries = createExpenseTemplate("groceries");
    const dinner = createExpenseTemplate("dinner");

    helpers.saveExpenseTemplate(groceries);
    helpers.saveExpenseTemplate(dinner);
    helpers.setDefaultExpenseTemplate(groceries.id);
    helpers.setOnlyUseCustomExpenseTemplates(true, dinner.id);
    helpers.deleteExpenseTemplate(groceries.id);

    expect(partyHandle.doc().onlyUseCustomExpenseTemplates).toBe(true);
    expect(partyHandle.doc().defaultExpenseTemplateId).toBe(dinner.id);
  });

  test("restores blank expenses after deleting the final custom template", () => {
    const { helpers, partyHandle } = createPartyHelpers();
    const groceries = createExpenseTemplate("groceries");

    helpers.saveExpenseTemplate(groceries);
    helpers.setOnlyUseCustomExpenseTemplates(true, groceries.id);
    helpers.deleteExpenseTemplate(groceries.id);

    expect(partyHandle.doc().onlyUseCustomExpenseTemplates).toBeUndefined();
    expect(partyHandle.doc().defaultExpenseTemplateId).toBeUndefined();
  });

  test("keeps blank expenses enabled when no custom template is available", () => {
    const { helpers, partyHandle } = createPartyHelpers();

    helpers.setOnlyUseCustomExpenseTemplates(true);

    expect(partyHandle.doc().onlyUseCustomExpenseTemplates).toBeUndefined();
    expect(partyHandle.doc().defaultExpenseTemplateId).toBeUndefined();
  });

  test("limits each party to four expense templates", () => {
    const { helpers, partyHandle } = createPartyHelpers();

    for (const id of ["one", "two", "three", "four"]) {
      helpers.saveExpenseTemplate(createExpenseTemplate(id));
    }

    expect(() => helpers.saveExpenseTemplate(createExpenseTemplate("five"))).toThrow(
      "Expense template limit reached",
    );
    expect(Object.keys(partyHandle.doc().expenseTemplates ?? {})).toHaveLength(4);
  });

  test("saves edits built from an existing document template", () => {
    const { helpers, partyHandle } = createPartyHelpers();
    const template = createExpenseTemplate("groceries");
    template.shares = {
      alice: { type: "divide", value: 1 },
      bob: { type: "divide", value: 2 },
    };
    helpers.saveExpenseTemplate(template);

    const storedTemplate = partyHandle.doc().expenseTemplates?.[template.id];
    expect(storedTemplate).toBeDefined();
    const editorValues = getExpenseTemplateEditorValues(storedTemplate, ["alice", "bob"]);

    expect(() =>
      helpers.saveExpenseTemplate({
        id: template.id,
        name: "Updated groceries",
        symbol: editorValues.symbol,
        paidBy: { type: "current-participant" },
        participantSelection: editorValues.participantSelection,
        shares: editorValues.shares,
      }),
    ).not.toThrow();
    expect(partyHandle.doc().expenseTemplates?.[template.id]?.name).toBe("Updated groceries");
  });

  test("preserves imported allocations through repeated title edits in a real document", async () => {
    const { helpers, repo } = createPartyHelpers();
    appWorkerMock.recalculateBalances.mockResolvedValue(true);

    try {
      const expense = await helpers.addExpenseToParty({
        ...createExpenseInput(),
        paidBy: { alice: 15000 },
        originalAmount: { amount: 100, currency: "USD" },
        exchangeRate: 150,
        shares: { alice: { type: "exact", value: 5000 }, bob: { type: "divide", value: 1 } },
      });

      const chunk = await repo.find<PartyExpenseChunk>(decodeExpenseId(expense.id).chunkId);

      for (const name of ["Renamed import", "Renamed again"]) {
        const saved = chunk.doc().expenses.find((entry) => entry.id === expense.id)!;
        const savedValues = { ...saved, amount: 150 };
        const form = new FormApi({ defaultValues: getExpenseEditorDraftValues(savedValues) });
        const unmount = form.mount();

        try {
          form.setFieldValue("name", name);
          const values = getExpenseEditorStoredValues(form.state.values, savedValues);
          await helpers.updateExpense({ ...saved, name: values.name, shares: values.shares });
          const updated = chunk.doc().expenses.find((entry) => entry.id === expense.id)!;
          expect(updated.name).toBe(name);
          expect(updated.shares.alice.value).toBe(5000);
          expect(updated.originalAmount).toEqual({ amount: 100, currency: "USD" });
          expect(updated.paidBy.alice).toBe(15000);
        } finally {
          unmount();
        }
      }
    } finally {
      await repo.shutdown();
    }
  });

  test.each([
    "legacy",
    "foreign",
    "missing-rate",
    "currency-only",
    "declined",
    "unconfirmed",
    "stale",
  ] as const)(
    "round-trips an explicit receipt currency decision for a %s expense",
    async (kind) => {
      const { helpers, repo } = createPartyHelpers();
      appWorkerMock.recalculateBalances.mockResolvedValue(true);

      try {
        const input = createExpenseInput();

        if (kind === "foreign") {
          input.originalAmount = { amount: 1000, currency: "GBP" };
          input.exchangeRate = 0.8;
          input.paidBy = { alice: 800 };
        }

        const expense = await helpers.addExpenseToParty(input);
        const chunk = await repo.find<PartyExpenseChunk>(decodeExpenseId(expense.id).chunkId);
        const saved = chunk.doc().expenses.find((entry) => entry.id === expense.id)!;
        const defaults: ExpenseEditorFormValues = getExpenseEditValues(saved);
        const form = new FormApi({ defaultValues: getExpenseEditorDraftValues(defaults) });
        const unmount = form.mount();

        try {
          const receipt: Receipt = {
            merchantName: "Cafe",
            titleSuggestions: ["Coffee"],
            total: "12.34",
            currency: "USD",
            currencyEvidence: kind === "unconfirmed" ? "$" : "US$",
            currencyEvidenceSource: null,
            items: [],
          };

          const selected: Partial<ReturnType<typeof getReceiptDraftValues>> = {};

          if (kind !== "declined") selected.currency = "USD";

          if (kind !== "currency-only") selected.amount = 12.34;
          const rates = { base: "EUR" as const, rates: { EUR: { rate: 1, date: "2026-11-12" } } };

          const foreignRates = {
            ...rates,
            rates: { ...rates.rates, USD: { rate: 2, date: "2026-11-12" } },
          };

          const baseline = getReceiptDraftValues(form.state.values, "EUR");

          if (kind === "stale") setExpenseEditorCurrency(form, "EUR", "GBP", 0.8);
          expect(
            applyReceiptSuggestions(form, {
              receipt,
              baseline,
              partyCurrency: "EUR",
              rates: kind === "missing-rate" ? rates : foreignRates,
              selected,
            }),
          ).toBe(!["declined", "unconfirmed", "stale"].includes(kind));
          const values = getExpenseEditorStoredValues(form.state.values, defaults);
          await helpers.updateExpense({
            ...saved,
            paidBy: { [values.paidBy]: convertToUnits(values.amount) },
            shares: values.shares,
            ...getExpenseConversionFields(values),
          });
          const updated = chunk.doc().expenses.find((entry) => entry.id === expense.id)!;
          expect(updated.name).toBe(saved.name);
          expect(updated.photos).toEqual(saved.photos);
          expect(updated.paidAt).toEqual(saved.paidAt);

          const expected = {
            legacy: {
              originalAmount: { amount: 1234, currency: "USD" },
              exchangeRate: 0.5,
              paid: 617,
            },
            foreign: {
              originalAmount: { amount: 1234, currency: "USD" },
              exchangeRate: 0.5,
              paid: 617,
            },
            "missing-rate": {
              originalAmount: { amount: 1234, currency: "USD" },
              exchangeRate: undefined,
              paid: 0,
            },
            "currency-only": {
              originalAmount: { amount: 1000, currency: "USD" },
              exchangeRate: 0.5,
              paid: 500,
            },
            declined: { originalAmount: undefined, exchangeRate: undefined, paid: 1000 },
            unconfirmed: { originalAmount: undefined, exchangeRate: undefined, paid: 1000 },
            stale: {
              originalAmount: { amount: 1000, currency: "GBP" },
              exchangeRate: 0.8,
              paid: 800,
            },
          }[kind];

          expect(updated.originalAmount).toEqual(expected.originalAmount);
          expect(updated.exchangeRate).toBe(expected.exchangeRate);
          expect(updated.paidBy.alice).toBe(expected.paid);

          // Reopen and apply a title alone without changing the newly saved money metadata.
          const reopenedDefaults: ExpenseEditorFormValues = getExpenseEditValues(updated);
          form.reset(getExpenseEditorDraftValues(reopenedDefaults));
          expect(
            applyReceiptSuggestions(form, {
              receipt,
              baseline: getReceiptDraftValues(form.state.values, "EUR"),
              partyCurrency: "EUR",
              rates: foreignRates,
              selected: { name: "Coffee" },
            }),
          ).toBe(true);
          const renamed = getExpenseEditorStoredValues(form.state.values, reopenedDefaults);
          await helpers.updateExpense({
            ...updated,
            name: renamed.name,
            shares: renamed.shares,
            ...getExpenseConversionFields(renamed),
          });
          const final = chunk.doc().expenses.find((entry) => entry.id === expense.id)!;
          expect(final.name).toBe("Coffee");
          expect(final.originalAmount).toEqual(updated.originalAmount);
          expect(final.exchangeRate).toBe(updated.exchangeRate);
          expect(final.paidBy).toEqual(updated.paidBy);
          expect(final.shares).toEqual(updated.shares);
        } finally {
          unmount();
        }
      } finally {
        await repo.shutdown();
      }
    },
  );

  test.each(["legacy", "foreign", "missing-rate"] as const)(
    "persists accepted receipt totals in the selected currency for %s expenses",
    async (kind) => {
      const { helpers, repo } = createPartyHelpers();
      appWorkerMock.recalculateBalances.mockResolvedValue(true);

      try {
        const input = createExpenseInput();
        input.paidBy = { alice: kind === "legacy" ? 1000 : kind === "foreign" ? 750 : 0 };

        if (kind !== "legacy") input.originalAmount = { amount: 1000, currency: "USD" };

        if (kind === "foreign") input.exchangeRate = 0.75;

        const expense = await helpers.addExpenseToParty(input);
        const chunk = await repo.find<PartyExpenseChunk>(decodeExpenseId(expense.id).chunkId);

        const receipt: Receipt = {
          titleSuggestions: ["Coffee"],
          merchantName: "Cafe",
          total: "15.70",
          currency: kind === "legacy" ? "EUR" : "USD",
          currencyEvidence: null,
          currencyEvidenceSource: null,
          items: [],
        };

        for (const total of ["15.70", "20.00"]) {
          const saved = chunk.doc().expenses.find((entry) => entry.id === expense.id)!;
          const defaults: ExpenseEditorFormValues = getExpenseEditValues(saved);
          const form = new FormApi({ defaultValues: getExpenseEditorDraftValues(defaults) });
          const unmount = form.mount();

          try {
            const baseline = {
              name: form.state.values.name,
              amount: getExpenseEditorCurrencyAmount(form.state.values),
              currency: form.state.values.originalAmount?.currency ?? "EUR",
            };

            const suggestions = getReceiptSuggestions({
              receipt: { ...receipt, total },
              partyCurrency: "EUR",
              current: baseline,
              baseline,
            });

            expect(suggestions.amount).toBe(Number(total));
            setExpenseEditorCurrencyAmount(form, suggestions.amount!);
            const values = getExpenseEditorStoredValues(form.state.values, defaults);
            await helpers.updateExpense({
              ...saved,
              paidBy: { [values.paidBy]: convertToUnits(values.amount) },
              shares: values.shares,
              ...getExpenseConversionFields(values),
            });
            const updated = chunk.doc().expenses.find((entry) => entry.id === expense.id)!;
            const expectedUnits = total === "15.70" ? 1570 : 2000;

            expect(updated.paidBy.alice).toBe(
              kind === "legacy"
                ? expectedUnits
                : kind === "foreign"
                  ? total === "15.70"
                    ? 1178
                    : 1500
                  : 0,
            );
            expect(updated.originalAmount).toEqual(
              kind === "legacy" ? undefined : { amount: expectedUnits, currency: "USD" },
            );
            expect(updated.exchangeRate).toBe(kind === "foreign" ? 0.75 : undefined);
            expect(updated.name).toBe(saved.name);
            expect(updated.paidAt).toEqual(saved.paidAt);
            expect(updated.photos).toEqual(saved.photos);
            expect(updated.shares.alice.type).toBe("divide");
            expect(updated.shares.bob.type).toBe("divide");
            expect(updated.shares.alice.value).toBe(1);
            expect(updated.shares.bob.value).toBe(1);
          } finally {
            unmount();
          }
        }
      } finally {
        await repo.shutdown();
      }
    },
  );

  test.each(["legacy", "currency-only", "fixed"] as const)(
    "round-trips %s currency defaults through a real template form and document",
    async (kind) => {
      const { helpers, partyHandle, repo } = createPartyHelpers();
      const unmountForms: Array<() => void> = [];
      appWorkerMock.recalculateBalances.mockResolvedValue(true);

      try {
        const template = createExpenseTemplate("currency-defaults");
        template.amount = 10000;
        template.expenseName = "Abroad";
        template.shares = {
          alice: { type: "exact", value: 2500 },
          bob: { type: "divide", value: 1 },
        };

        if (kind !== "legacy") {
          template.currency = "USD";
          template.exchangeRateMode = kind === "fixed" ? "fixed" : "latest";
        }

        if (kind === "fixed") template.exchangeRate = 0.8;

        if (kind === "currency-only") {
          delete template.amount;
          template.shares = {};
          template.participantSelection = "specific";
        }

        helpers.saveExpenseTemplate(template);

        const form = new FormApi({
          defaultValues: getExpenseTemplateEditorValues(
            partyHandle.doc().expenseTemplates?.[template.id],
          ),
        });

        unmountForms.push(form.mount());
        form.setFieldValue("name", "Renamed currency defaults");
        helpers.saveExpenseTemplate(
          getExpenseTemplateFromEditorValues(template.id, form.state.values),
        );
        const saved = partyHandle.doc().expenseTemplates?.[template.id];
        expect(saved).toMatchObject({ name: "Renamed currency defaults", shares: template.shares });
        expect(saved?.currency).toBe(template.currency);
        expect(saved?.exchangeRateMode).toBe(template.exchangeRateMode);
        expect(saved?.exchangeRate).toBe(template.exchangeRate);

        let persisted: Expense | undefined;

        if (kind !== "currency-only") {
          const values = resolveExpenseTemplateValues({
            currentParticipantId: "alice",
            now: new Date(),
            party: partyHandle.doc(),
            templateId: template.id,
          });

          const expense = await helpers.addExpenseToParty({
            name: values.name,
            paidAt: values.paidAt,
            paidBy: { [values.paidBy]: convertToUnits(values.amount) },
            shares: values.shares,
            photos: [],
            ...getExpenseConversionFields(values),
          });

          const chunk = (
            await repo.find<PartyExpenseChunk>(decodeExpenseId(expense.id).chunkId)
          ).doc();

          persisted = chunk.expenses.find((entry) => entry.id === expense.id);
        }

        expect(persisted?.paidBy.alice).toBe(
          kind === "fixed" ? 8000 : kind === "legacy" ? 10000 : undefined,
        );
        expect(persisted?.originalAmount?.amount).toBe(kind === "fixed" ? 10000 : undefined);
        expect(persisted?.shares.alice.value).toBe(
          kind === "fixed" ? 2000 : kind === "legacy" ? 2500 : undefined,
        );

        const reopened = new FormApi({
          defaultValues: getExpenseTemplateEditorValues(
            partyHandle.doc().expenseTemplates?.[template.id],
          ),
        });

        unmountForms.push(reopened.mount());
        reopened.setFieldValue("exchangeRateMode", "latest");
        reopened.setFieldValue("exchangeRate", null);
        helpers.saveExpenseTemplate(
          getExpenseTemplateFromEditorValues(template.id, reopened.state.values),
        );
        expect(partyHandle.doc().expenseTemplates?.[template.id]?.exchangeRate).toBeUndefined();
        reopened.setFieldValue("currency", null);
        helpers.saveExpenseTemplate(
          getExpenseTemplateFromEditorValues(template.id, reopened.state.values),
        );
        expect(partyHandle.doc().expenseTemplates?.[template.id]?.currency).toBeUndefined();
        expect(partyHandle.doc().expenseTemplates?.[template.id]?.exchangeRateMode).toBeUndefined();
      } finally {
        for (const unmount of unmountForms) unmount();
        await repo.shutdown();
      }
    },
  );

  test("a partial repayment leaves only the unpaid cent to settle in Automerge", async () => {
    const { helpers, partyHandle, repo } = createPartyHelpers();
    appWorkerMock.recalculateBalances.mockResolvedValue(true);

    try {
      const lunch = await helpers.addExpenseToParty(createExpenseInput());
      const chunk = await repo.find<PartyExpenseChunk>(decodeExpenseId(lunch.id).chunkId);

      const suggestions = () =>
        simplifyBalanceTransactions(
          calculateBalancesByParticipant(chunk.doc().expenses, partyHandle.doc().participants),
        );

      const [suggestion] = suggestions();
      expect(suggestion).toEqual({ fromId: "bob", toId: "alice", amount: -500 });

      const partial = await helpers.addExpenseToParty(
        createSettlementExpense({
          ...suggestion,
          name: "Partial payment to Alice",
          paidAt: new Date(),
          amount: convertToUnits(4.99),
        }),
      );

      const saved = chunk.doc().expenses.find((expense) => expense.id === partial.id);
      expect(saved).toMatchObject({
        paidBy: { bob: 499 },
        shares: { alice: { type: "divide", value: 1 } },
        isTransfer: true,
        transferKind: "settlement",
      });
      expect(suggestions()).toEqual([{ fromId: "bob", toId: "alice", amount: -1 }]);

      const [remainder] = suggestions();
      await helpers.addExpenseToParty(
        createSettlementExpense({
          ...remainder,
          name: "Paid debt to Alice",
          paidAt: new Date(),
          amount: Math.abs(remainder.amount),
        }),
      );
      expect(suggestions()).toEqual([]);
      expect(chunk.doc().expenses.find((expense) => expense.id === lunch.id)).toEqual(lunch);
    } finally {
      await repo.shutdown();
    }
  });

  test("persists settlement transferKind and preserves it through live edit copies and repeated saves", async () => {
    const { helpers, repo } = createPartyHelpers();
    appWorkerMock.recalculateBalances.mockResolvedValue(true);

    try {
      const created = await helpers.addExpenseToParty(
        createSettlementExpense({
          name: "Paid debt to Bob",
          paidAt: new Date("2026-06-01T10:00:00.000Z"),
          fromId: "alice",
          toId: "bob",
          amount: 2500,
        }),
      );

      const chunkHandle = await repo.find<PartyExpenseChunk>(decodeExpenseId(created.id).chunkId);
      const initialSaved = chunkHandle.doc().expenses.find((entry) => entry.id === created.id)!;

      expect(initialSaved.isTransfer).toBe(true);
      expect(initialSaved.transferKind).toBe("settlement");
      expect(initialSaved.__hash).toBe(calculateExpenseHash(initialSaved));

      for (const nextName of ["Paid debt to Bob (Bank)", "Paid debt to Bob (Final)"]) {
        const saved = chunkHandle.doc().expenses.find((entry) => entry.id === created.id)!;
        const defaults: ExpenseEditorFormValues = getExpenseEditValues(saved);
        const form = new FormApi({ defaultValues: getExpenseEditorDraftValues(defaults) });
        const unmount = form.mount();

        try {
          const previousValues = getExpenseEditorStoredValues(form.state.values, defaults);
          form.setFieldValue("name", nextName);
          const currentValues = getExpenseEditorStoredValues(form.state.values, defaults);

          applyExpenseEditDraftChange(chunkHandle, created.id, previousValues, currentValues);

          const withEditCopy = chunkHandle.doc().expenses.find((entry) => entry.id === created.id)!;
          expect(withEditCopy.__editCopy?.isTransfer).toBe(true);
          expect(withEditCopy.__editCopy?.transferKind).toBe("settlement");
          expect(withEditCopy.__editCopy?.__hash).toBe(
            calculateExpenseHash(createExpenseFromEditValues(saved, currentValues)),
          );

          const updatedExpense = createExpenseFromEditValues(withEditCopy, currentValues);
          await helpers.updateExpense({
            ...updatedExpense,
            __hash: calculateExpenseHash(updatedExpense),
          });

          const persisted = chunkHandle.doc().expenses.find((entry) => entry.id === created.id)!;
          expect(persisted.name).toBe(nextName);
          expect(persisted.isTransfer).toBe(true);
          expect(persisted.transferKind).toBe("settlement");
          expect(persisted.__hash).toBe(calculateExpenseHash(persisted));
          expect(persisted.__editCopy).toBeUndefined();
        } finally {
          unmount();
        }
      }
    } finally {
      await repo.shutdown();
    }
  });

  test("persists cross-group transferKind across real origin and destination parties and preserves it on edit", async () => {
    const { helpers: originHelpers, repo } = createPartyHelpers();
    appWorkerMock.recalculateBalances.mockResolvedValue(true);

    try {
      const destinationHandle = repo.create<Party>({
        ...createParty(),
        name: "Destination party",
        participants: {
          "alice-dest": createParticipant("alice-dest", "Alice"),
          "bob-dest": createParticipant("bob-dest", "Bob"),
        },
      });

      destinationHandle.change((party) => {
        party.id = destinationHandle.documentId;
      });

      const destinationHelpers = getPartyHelpers(repo, destinationHandle);

      const { originExpense, destinationExpense } = await originHelpers.transferDebtToParty({
        destinationPartyId: destinationHandle.documentId,
        originDebtorId: "alice",
        originCreditorId: "bob",
        destinationDebtorId: "alice-dest",
        destinationCreditorId: "bob-dest",
        amount: 4000,
        paidAt: new Date("2026-06-02T12:00:00.000Z"),
        originExpenseName: "Debt transfer to Destination party",
        destinationExpenseName: "Debt transfer from Test party",
      });

      const originChunk = await repo.find<PartyExpenseChunk>(
        decodeExpenseId(originExpense.id).chunkId,
      );

      const destinationChunk = await repo.find<PartyExpenseChunk>(
        decodeExpenseId(destinationExpense.id).chunkId,
      );

      const savedOrigin = originChunk
        .doc()
        .expenses.find((entry) => entry.id === originExpense.id)!;

      const savedDestination = destinationChunk
        .doc()
        .expenses.find((entry) => entry.id === destinationExpense.id)!;

      expect(savedOrigin.isTransfer).toBe(true);
      expect(savedOrigin.transferKind).toBe("cross-group-out");
      expect(savedOrigin.__hash).toBe(calculateExpenseHash(savedOrigin));

      expect(savedDestination.isTransfer).toBe(true);
      expect(savedDestination.transferKind).toBe("cross-group-in");
      expect(savedDestination.__hash).toBe(calculateExpenseHash(savedDestination));

      for (const { chunk, expenseId, expectedKind, partyHelpers, renamedTitle } of [
        {
          chunk: originChunk,
          expenseId: originExpense.id,
          expectedKind: "cross-group-out" as const,
          partyHelpers: originHelpers,
          renamedTitle: "Moved debt out",
        },
        {
          chunk: destinationChunk,
          expenseId: destinationExpense.id,
          expectedKind: "cross-group-in" as const,
          partyHelpers: destinationHelpers,
          renamedTitle: "Moved debt in",
        },
      ]) {
        const saved = chunk.doc().expenses.find((entry) => entry.id === expenseId)!;
        const defaults: ExpenseEditorFormValues = getExpenseEditValues(saved);
        const form = new FormApi({ defaultValues: getExpenseEditorDraftValues(defaults) });
        const unmount = form.mount();

        try {
          form.setFieldValue("name", renamedTitle);
          const storedValues = getExpenseEditorStoredValues(form.state.values, defaults);
          const updatedExpense = createExpenseFromEditValues(saved, storedValues);
          await partyHelpers.updateExpense({
            ...updatedExpense,
            __hash: calculateExpenseHash(updatedExpense),
          });

          const persisted = chunk.doc().expenses.find((entry) => entry.id === expenseId)!;
          expect(persisted.name).toBe(renamedTitle);
          expect(persisted.isTransfer).toBe(true);
          expect(persisted.transferKind).toBe(expectedKind);
          expect(persisted.__hash).toBe(calculateExpenseHash(persisted));
        } finally {
          unmount();
        }
      }
    } finally {
      await repo.shutdown();
    }
  });

  test.each([
    { label: "regular", isTransfer: undefined },
    { label: "migrated-regular", isTransfer: false },
    { label: "legacy-transfer", isTransfer: true },
  ] as const)(
    "preserves absent transferKind without writing undefined when editing a $label expense",
    async ({ isTransfer }) => {
      const { helpers, repo } = createPartyHelpers();
      appWorkerMock.recalculateBalances.mockResolvedValue(true);

      try {
        const input = createExpenseInput();

        if (isTransfer !== undefined) {
          input.isTransfer = isTransfer;
        }

        const created = await helpers.addExpenseToParty(input);
        const chunkHandle = await repo.find<PartyExpenseChunk>(decodeExpenseId(created.id).chunkId);
        const saved = chunkHandle.doc().expenses.find((entry) => entry.id === created.id)!;

        expect(Object.hasOwn(saved, "transferKind")).toBe(false);

        const defaults: ExpenseEditorFormValues = getExpenseEditValues(saved);
        const form = new FormApi({ defaultValues: getExpenseEditorDraftValues(defaults) });
        const unmount = form.mount();

        try {
          form.setFieldValue("name", "Edited title");
          const storedValues = getExpenseEditorStoredValues(form.state.values, defaults);
          const updatedExpense = createExpenseFromEditValues(saved, storedValues);
          await helpers.updateExpense({
            ...updatedExpense,
            __hash: calculateExpenseHash(updatedExpense),
          });

          const persisted = chunkHandle.doc().expenses.find((entry) => entry.id === created.id)!;
          expect(persisted.name).toBe("Edited title");
          expect(persisted.isTransfer).toBe(isTransfer);
          expect(Object.hasOwn(persisted, "isTransfer")).toBe(isTransfer !== undefined);
          expect(Object.hasOwn(persisted, "transferKind")).toBe(false);
          expect(persisted.__hash).toBe(calculateExpenseHash(persisted));
        } finally {
          unmount();
        }
      } finally {
        await repo.shutdown();
      }
    },
  );

  test("omits explicitly undefined transfer keys during Automerge insertion and diff updates", async () => {
    const { helpers, repo } = createPartyHelpers();
    appWorkerMock.recalculateBalances.mockResolvedValue(true);

    try {
      const inserted = await helpers.addExpenseToParty({
        ...createExpenseInput(),
        isTransfer: undefined,
        transferKind: undefined,
      });

      const insertedChunk = await repo.find<PartyExpenseChunk>(
        decodeExpenseId(inserted.id).chunkId,
      );

      const savedInserted = insertedChunk.doc().expenses.find((entry) => entry.id === inserted.id)!;

      expect(Object.hasOwn(savedInserted, "isTransfer")).toBe(false);
      expect(Object.hasOwn(savedInserted, "transferKind")).toBe(false);
      expect(savedInserted.__hash).toBe(calculateExpenseHash(savedInserted));

      const settlement = await helpers.addExpenseToParty(
        createSettlementExpense({
          name: "Paid debt to Bob",
          paidAt: new Date("2026-06-03T10:00:00.000Z"),
          fromId: "alice",
          toId: "bob",
          amount: 1500,
        }),
      );

      const settlementChunk = await repo.find<PartyExpenseChunk>(
        decodeExpenseId(settlement.id).chunkId,
      );

      const savedSettlement = settlementChunk
        .doc()
        .expenses.find((entry) => entry.id === settlement.id)!;

      expect(savedSettlement.transferKind).toBe("settlement");

      const cleared: Expense = {
        ...savedSettlement,
        transferKind: undefined,
      };

      cleared.__hash = calculateExpenseHash(cleared);
      await helpers.updateExpense(cleared);

      const persistedCleared = settlementChunk
        .doc()
        .expenses.find((entry) => entry.id === settlement.id)!;

      expect(persistedCleared.isTransfer).toBe(true);
      expect(Object.hasOwn(persistedCleared, "transferKind")).toBe(false);
      expect(persistedCleared.__hash).toBe(calculateExpenseHash(persistedCleared));
    } finally {
      await repo.shutdown();
    }
  });

  test("rejects transferKind without isTransfer: true or unsupported kinds on insert and update without mutating documents", async () => {
    const { helpers, partyHandle, repo } = createPartyHelpers();
    appWorkerMock.recalculateBalances.mockResolvedValue(true);

    try {
      await expect(
        helpers.addExpenseToParty({
          ...createExpenseInput(),
          transferKind: "settlement",
        }),
      ).rejects.toThrow("transferKind requires isTransfer to be true");

      await expect(
        helpers.addExpenseToParty({
          ...createExpenseInput(),
          isTransfer: false,
          transferKind: "cross-group-out",
        }),
      ).rejects.toThrow("transferKind requires isTransfer to be true");

      await expect(
        helpers.addExpenseToParty({
          ...createExpenseInput(),
          isTransfer: true,
          // SAFETY: Deliberately passing an unsupported runtime value to verify write-boundary validation.
          transferKind: "bogus" as Expense["transferKind"],
        }),
      ).rejects.toThrow("Unsupported transferKind");

      expect(partyHandle.doc().chunkRefs).toEqual([]);

      const legacyTransfer = await helpers.addExpenseToParty({
        ...createExpenseInput(),
        isTransfer: true,
      });

      const chunkHandle = await repo.find<PartyExpenseChunk>(
        decodeExpenseId(legacyTransfer.id).chunkId,
      );

      const savedLegacy = chunkHandle
        .doc()
        .expenses.find((entry) => entry.id === legacyTransfer.id)!;

      expect(savedLegacy.isTransfer).toBe(true);
      expect(Object.hasOwn(savedLegacy, "transferKind")).toBe(false);

      await expect(
        helpers.updateExpense({
          ...savedLegacy,
          isTransfer: false,
          transferKind: "cross-group-out",
        }),
      ).rejects.toThrow("transferKind requires isTransfer to be true");

      await expect(
        helpers.updateExpense({
          ...savedLegacy,
          isTransfer: true,
          // SAFETY: Deliberately passing an unsupported runtime value to verify update-boundary validation.
          transferKind: "bogus" as Expense["transferKind"],
        }),
      ).rejects.toThrow("Unsupported transferKind");

      const stillSaved = chunkHandle
        .doc()
        .expenses.find((entry) => entry.id === legacyTransfer.id)!;

      expect(stillSaved.isTransfer).toBe(true);
      expect(Object.hasOwn(stillSaved, "transferKind")).toBe(false);
    } finally {
      await repo.shutdown();
    }
  });
});

function createPartyHelpers(storage?: StorageAdapterInterface) {
  const repo = new Repo({
    network: [],
    storage,
  });

  const partyHandle = repo.create<Party>(createParty());

  partyHandle.change((party) => {
    party.id = partyHandle.documentId;
  });

  return {
    helpers: getPartyHelpers(repo, partyHandle),
    partyHandle,
    repo,
  };
}

function createParty(): Party {
  // SAFETY: Synthetic document IDs only key the in-memory fixture; this test never decodes them or opens a network document.
  return {
    id: "" as DocumentId,
    type: "party",
    name: "Test party",
    symbol: "🧪",
    description: "",
    currency: "EUR",
    participants: {
      alice: createParticipant("alice", "Alice"),
      bob: createParticipant("bob", "Bob"),
    },
    chunkRefs: [],
  };
}

function createParticipant(id: PartyParticipant["id"], name: PartyParticipant["name"]) {
  return {
    id,
    name,
  };
}

function createExpenseInput(): Omit<Expense, "id" | "__hash"> {
  return {
    name: "Lunch",
    paidAt: new Date("2024-01-01T12:00:00.000Z"),
    paidBy: {
      alice: 1000,
    },
    shares: {
      alice: {
        type: "divide",
        value: 1,
      },
      bob: {
        type: "divide",
        value: 1,
      },
    },
    photos: [],
  };
}

function createExpenseTemplate(id: string): ExpenseTemplate {
  return {
    id,
    name: id,
    symbol: "🧾",
    paidBy: { type: "current-participant" },
    participantSelection: "specific",
    shares: {},
  };
}

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe("Timeline persistence", () => {
  test("flushes the deletion snapshot before removing the live expense", async ({
    onTestFinished,
  }) => {
    const storage = createMemoryStorage();
    const { helpers, repo, partyHandle } = createPartyHelpers(storage);
    onTestFinished(() => repo.shutdown());
    appWorkerMock.recalculateBalances.mockResolvedValue(true);
    const expense = await helpers.addExpenseToParty(createExpenseInput());
    const chunk = await repo.find<PartyExpenseChunk>(decodeExpenseId(expense.id).chunkId);
    const historyId = timelineRefs(partyHandle.doc())[0].chunkId;
    await repo.flush([historyId, partyHandle.documentId, chunk.documentId]);
    await withHeldWrite({
      storage,
      documentId: historyId,
      save: () => helpers.removeExpense(expense.id),
      whileHeld() {
        expect(chunk.doc().expenses[0].id).toBe(expense.id);
      },
    });

    expect(chunk.doc().expenses).toEqual([]);
    const reopened = openSnapshot(storage, onTestFinished);
    const history = await reopened.find<PartyTimelineChunk>(historyId);
    expect(history.doc().entries[0]).toMatchObject({
      type: "expense.deleted",
      snapshot: { id: expense.id, paidBy: { alice: 1000 } },
    });
  });

  test("deletes a Bob-only split after adding Alice and snapshots both shares", async ({
    onTestFinished,
  }) => {
    const { helpers, repo, partyHandle } = createPartyHelpers();
    onTestFinished(() => repo.shutdown());
    appWorkerMock.recalculateBalances.mockResolvedValue(true);
    const input = createExpenseInput();

    const expense = await helpers.addExpenseToParty({
      ...input,
      shares: { bob: input.shares.bob },
    });

    const chunk = await repo.find<PartyExpenseChunk>(decodeExpenseId(expense.id).chunkId);
    const saved = chunk.doc().expenses[0];
    const updated = { ...saved, shares: { ...saved.shares, alice: input.shares.alice } };
    await helpers.updateExpense({ ...updated, __hash: calculateExpenseHash(updated) });

    expect(Object.keys(chunk.doc().expenses[0].shares)).toEqual(["bob", "alice"]);
    await expect(helpers.removeExpense(expense.id)).resolves.toBe(true);
    expect(chunk.doc().expenses).toEqual([]);
    const history = await repo.find<PartyTimelineChunk>(timelineRefs(partyHandle.doc())[0].chunkId);
    expect(history.doc().entries[0]).toMatchObject({
      type: "expense.deleted",
      snapshot: { id: expense.id, shares: input.shares },
    });
  });

  test.for([
    { delivery: "expense only", hash: "stale" },
    { delivery: "expense only", hash: "refreshed" },
    { delivery: "expense and history", hash: "stale" },
    { delivery: "expense and history", hash: "refreshed" },
  ] as const)(
    "retracts only the rejected deletion when a peer edit arrives mid-save ($delivery, $hash hash)",
    async ({ delivery, hash }, { onTestFinished }) => {
      const storage = createMemoryStorage();
      const { helpers, repo, partyHandle } = createPartyHelpers(storage);
      onTestFinished(() => repo.shutdown());
      appWorkerMock.recalculateBalances.mockResolvedValue(true);
      const expense = await helpers.addExpenseToParty(createExpenseInput());
      const chunk = await repo.find<PartyExpenseChunk>(decodeExpenseId(expense.id).chunkId);
      const historyId = timelineRefs(partyHandle.doc())[0].chunkId;
      const history = await repo.find<PartyTimelineChunk>(historyId);
      const before = history.doc().entries;
      await repo.flush([historyId, partyHandle.documentId, chunk.documentId]);

      const peer = openSnapshot(storage, onTestFinished);
      const peerParty = await peer.find<Party>(partyHandle.documentId);
      const peerChunk = await peer.find<PartyExpenseChunk>(chunk.documentId);
      const peerHistory = await peer.find<PartyTimelineChunk>(historyId);
      const edited = { ...peerChunk.doc().expenses[0], name: "Edited" };
      const peerHash = hash === "stale" ? expense.__hash : calculateExpenseHash(edited);
      await getPartyHelpers(peer, peerParty).updateExpense({ ...edited, __hash: peerHash });
      expect(peerChunk.doc().expenses[0].__hash).toBe(peerHash);
      expect(peerHistory.doc().entries.map((entry) => entry.type)).toEqual([
        "expense.updated",
        "expense.created",
      ]);

      const removal = withHeldWrite({
        storage,
        documentId: historyId,
        save: () => helpers.removeExpense(expense.id),
        async whileHeld() {
          chunk.merge(peerChunk);
          await repo.flush([chunk.documentId]);

          if (delivery === "expense and history") history.merge(peerHistory);
        },
      });

      await expect(removal).rejects.toThrow("Expense changed during deletion");
      expect(chunk.doc().expenses).toEqual(peerChunk.doc().expenses);
      const reopened = openSnapshot(storage, onTestFinished);
      const persistedChunk = await reopened.find<PartyExpenseChunk>(chunk.documentId);
      expect(persistedChunk.doc().expenses).toEqual(peerChunk.doc().expenses);
      expect(persistedChunk.doc().expenses[0].name).toBe("Edited");
      const persisted = await reopened.find<PartyTimelineChunk>(historyId);
      expect(persisted.doc().entries).toEqual(
        delivery === "expense only" ? before : peerHistory.doc().entries,
      );

      // Late or repeated history delivery must converge without reviving the deletion.
      persisted.merge(peerHistory);
      expect(persisted.doc().entries).toEqual(peerHistory.doc().entries);
    },
  );

  test.for(["idle", "reordered"] as const)(
    "credits Bob for the draft loaded into the editor (%s)",
    async (scenario, { onTestFinished }) => {
      const { repo, partyHandle } = createPartyHelpers();
      onTestFinished(() => repo.shutdown());
      appWorkerMock.recalculateBalances.mockResolvedValue(true);
      const helpers = getPartyHelpers(repo, partyHandle, { actorId: "alice" });
      const expense = await helpers.addExpenseToParty(createExpenseInput());
      const chunk = await repo.find<PartyExpenseChunk>(decodeExpenseId(expense.id).chunkId);
      const opened = new Date(Date.now() - (scenario === "idle" ? editSessionDuration + 1000 : 0));
      const values = getExpenseEditValues(chunk.doc().expenses[0]);
      applyExpenseEditDraftChange(
        chunk,
        expense.id,
        values,
        { ...values, name: "Dinner" },
        opened,
        "bob",
      );
      const saved = chunk.doc().expenses[0];
      const session = getExpenseEditSession(saved, opened.getTime());
      const form = new FormApi({ defaultValues: session.values });
      onTestFinished(form.mount());

      if (scenario === "idle") {
        form.setFieldValue("amount", 12);
        applyExpenseEditDraftChange(
          chunk,
          expense.id,
          session.values,
          form.state.values,
          opened,
          "alice",
        );
      } else {
        form.setFieldValue(
          "shares",
          Object.fromEntries(Object.entries(session.values.shares).reverse()),
        );
      }

      const updated = createExpenseFromEditValues(saved, form.state.values);
      const hash = calculateExpenseHash(updated);
      expect(hash).not.toBe(calculateExpenseHash(saved.__editCopy!));
      expect(getExpenseEditSession(chunk.doc().expenses[0]).draftContributorIds).toEqual(
        scenario === "idle" ? [] : ["bob"],
      );
      await helpers.updateExpense({ ...updated, __hash: hash }, session.draftContributorIds);
      expect(chunk.doc().expenses[0]).toMatchObject({
        name: "Dinner",
        paidBy: { alice: scenario === "idle" ? 1200 : 1000 },
      });

      const history = await repo.find<PartyTimelineChunk>(
        timelineRefs(partyHandle.doc())[0].chunkId,
      );

      expect(history.doc().entries[0]).toMatchObject({
        type: "expense.updated",
        coActorIds: ["bob"],
      });
    },
  );

  test.for([true, false])(
    "ignores discarded draft contributors (expired = %s)",
    async (expired, { onTestFinished }) => {
      const { repo, partyHandle, helpers } = createPartyHelpers();
      onTestFinished(() => repo.shutdown());
      appWorkerMock.recalculateBalances.mockResolvedValue(true);
      const expense = await helpers.addExpenseToParty(createExpenseInput());
      const chunk = await repo.find<PartyExpenseChunk>(decodeExpenseId(expense.id).chunkId);
      const values = getExpenseEditValues(chunk.doc().expenses[0]);
      applyExpenseEditDraftChange(
        chunk,
        expense.id,
        values,
        { ...values, name: "Draft" },
        expired ? new Date(0) : new Date(),
        "bob",
      );
      const session = getExpenseEditSession(chunk.doc().expenses[0]);
      const updated = { ...expense, name: "Draft" };
      await helpers.updateExpense(
        { ...updated, __hash: calculateExpenseHash(updated) },
        expired ? session.draftContributorIds : undefined,
      );

      const history = await repo.find<PartyTimelineChunk>(
        timelineRefs(partyHandle.doc())[0].chunkId,
      );

      expect(history.doc().entries[0].type).toBe("expense.updated");
      expect(history.doc().entries[0]).not.toHaveProperty("coActorIds");
    },
  );

  test("legacy documents, collaborative drafts and hard deletes round trip through restoration", async ({
    onTestFinished,
  }) => {
    const { partyHandle, repo } = createPartyHelpers();
    onTestFinished(() => repo.shutdown());
    appWorkerMock.recalculateBalances.mockResolvedValue(true);
    const helpers = getPartyHelpers(repo, partyHandle, { actorId: "alice" });
    const photo = repo.create({}).documentId;
    const input = { ...createExpenseInput(), photos: [photo] };

    const legacy = await getPartyHelpers(repo, partyHandle, {
      skipTimeline: true,
    }).addExpenseToParty(input);

    expect(timelineRefs(partyHandle.doc())).toEqual([]);
    const expense = await helpers.addExpenseToParty(input);
    const chunk = await repo.find<PartyExpenseChunk>(decodeExpenseId(expense.id).chunkId);
    const history = await repo.find<PartyTimelineChunk>(timelineRefs(partyHandle.doc())[0].chunkId);
    expect(history.doc().entries).toMatchObject([
      { type: "expense.created", actorId: "alice", expenseId: expense.id, totalAmount: 1000 },
    ]);
    const original = chunk.doc().expenses[0];
    const values = getExpenseEditValues(original);
    const now = new Date();
    applyExpenseEditDraftChange(
      chunk,
      expense.id,
      values,
      { ...values, name: "Dinner" },
      now,
      "alice",
    );
    const other = repo.clone(chunk);
    const draft = getExpenseEditValues(chunk.doc().expenses[0]);
    applyExpenseEditDraftChange(chunk, expense.id, draft, { ...draft, amount: 12 }, now, "bob");
    applyExpenseEditDraftChange(
      other,
      expense.id,
      draft,
      { ...draft, name: "Supper" },
      now,
      "carol",
    );
    chunk.merge(other);
    const merged = chunk.doc().expenses[0];
    expect(merged.__editCopyContributors).toEqual({ alice: true, bob: true, carol: true });
    expect(calculateExpenseHash(merged)).toBe(calculateExpenseHash(original));
    const session = getExpenseEditSession(merged);
    const updated = createExpenseFromEditValues(merged, session.values);
    await helpers.updateExpense(
      { ...updated, __hash: calculateExpenseHash(updated) },
      session.draftContributorIds,
    );
    expect(chunk.doc().expenses[0].__editCopyContributors).toBeUndefined();
    expect(chunk.doc().expenses[0].__editCopy).toBeUndefined();
    const edit = history.doc().entries[0];
    expect(edit).toMatchObject({
      type: "expense.updated",
      actorId: "alice",
      changes: {
        name: { before: "Lunch", after: "Supper" },
        paidBy: { before: { alice: 1000 }, after: { alice: 1200 } },
      },
    });

    if (edit.type !== "expense.updated") throw new Error("Missing edit");
    expect(new Set(edit.coActorIds)).toEqual(new Set(["bob", "carol"]));
    await helpers.removeExpense(expense.id);
    expect(await helpers.removeExpense(expense.id)).toBe(false);
    expect(chunk.doc().expenses.map((item) => item.id)).toEqual([legacy.id]);
    const deletion = history.doc().entries[0];

    if (deletion.type !== "expense.deleted") throw new Error("Missing deletion");
    expect(deletion.snapshot.photos).toEqual([photo]);
    expect(deletion.snapshot).not.toHaveProperty("__hash");
    expect(deletion.snapshot).not.toHaveProperty("__editCopyContributors");
    const peer = new Repo({ network: [] });
    onTestFinished(() => peer.shutdown());

    const peerParty = peer.import<Party>(save(partyHandle.doc()), {
      docId: partyHandle.documentId,
    });

    const peerChunk = peer.import<PartyExpenseChunk>(save(chunk.doc()), {
      docId: chunk.documentId,
    });

    peer.import<PartyTimelineChunk>(save(history.doc()), { docId: history.documentId });
    const options = { deletedEventId: deletion.id };
    appWorkerMock.recalculateBalances.mockClear();
    expect(await helpers.restoreExpense(deletion.snapshot, options)).toBe(true);
    expect(await helpers.restoreExpense(deletion.snapshot, options)).toBe(false);
    expect(appWorkerMock.recalculateBalances).toHaveBeenCalledWith(partyHandle.documentId);
    expect(history.doc().entries[0]).toMatchObject({
      type: "expense.restored",
      expenseId: expense.id,
      restoredFromEventId: deletion.id,
    });
    expect(history.doc().entries).toHaveLength(4);
    await getPartyHelpers(peer, peerParty, { actorId: "bob" }).restoreExpense(
      deletion.snapshot,
      options,
    );
    chunk.merge(peerChunk);
    await flushPromises();
    expect(chunk.doc().expenses.map((item) => item.id)).toEqual([expense.id, legacy.id]);
    expect(chunk.doc().expenses[0]).toEqual({
      ...deletion.snapshot,
      __hash: calculateExpenseHash(deletion.snapshot),
    });
  });

  test("records only changed details and participants and rolls over a full chunk", async ({
    onTestFinished,
  }) => {
    const { partyHandle, repo } = createPartyHelpers();
    onTestFinished(() => repo.shutdown());
    const helpers = getPartyHelpers(repo, partyHandle, { actorId: "alice" });
    partyHandle.change((doc) => {
      doc.timelineChunkRefs = [];
    });
    await helpers.updateDetails({ name: "Weekend", description: "", symbol: "🧪" });
    await helpers.updateDetails({ name: "Weekend", description: "", symbol: "🧪" });
    const first = await repo.find<PartyTimelineChunk>(timelineRefs(partyHandle.doc())[0].chunkId);
    expect(first.doc().entries).toMatchObject([
      { type: "party.updated", changes: { name: { before: "Test party", after: "Weekend" } } },
    ]);
    expect(first.doc().maxSize).toBe(500);
    first.change((doc) => {
      doc.maxSize = 1;
    });
    await helpers.updateParticipants({
      added: [createParticipant("carol", "Carol")],
      updated: { bob: { name: "Rob", isArchived: true } },
    });
    await helpers.updateParticipants({ updated: { bob: { isArchived: false } } });
    const refs = timelineRefs(partyHandle.doc());
    expect(refs).toHaveLength(2);
    const second = await repo.find<PartyTimelineChunk>(refs[0].chunkId);
    expect(second.doc().entries.map((e) => e.type)).toEqual([
      "participant.unarchived",
      "participant.archived",
      "participant.renamed",
      "participant.added",
    ]);
    expect(first.doc().entries).toHaveLength(1);
  });
});

test("keeps both timeline references when offline legacy clients initialize history independently", async ({
  onTestFinished,
}) => {
  const { partyHandle, repo, helpers } = createPartyHelpers();
  onTestFinished(() => repo.shutdown());
  const peer = new Repo({ network: [] });
  onTestFinished(() => peer.shutdown());
  const other = peer.import<Party>(save(partyHandle.doc()), { docId: partyHandle.documentId });
  await helpers.updateParticipants({ updated: { bob: { name: "Rob" } } });
  await getPartyHelpers(peer, other).updateParticipants({ updated: { alice: { name: "Alicia" } } });

  const first = timelineRefs(partyHandle.doc())[0];
  const second = timelineRefs(other.doc())[0];
  const remote = await peer.find<PartyTimelineChunk>(second.chunkId);
  repo.import<PartyTimelineChunk>(save(remote.doc()), { docId: second.chunkId });

  // Determine the winning branch without syncing the two writers yet.
  const preview = repo.clone(partyHandle);
  preview.merge(other);
  const localWins = preview.doc().timelineChunkRefs?.[0].chunkId === first.chunkId;
  partyHandle.change((doc) => {
    doc.timelineChunkRefs![0].createdAt = new Date(localWins ? 1 : 2);
  });
  other.change((doc) => {
    doc.timelineChunkRefs![0].createdAt = new Date(localWins ? 2 : 1);
  });
  partyHandle.merge(other);
  const refs = timelineRefs(partyHandle.doc());
  expect(refs.map((ref) => ref.chunkId)).toEqual(
    localWins ? [second.chunkId, first.chunkId] : [first.chunkId, second.chunkId],
  );
  expect(refs[0].chunkId).not.toBe(partyHandle.doc().timelineChunkRefs?.[0].chunkId);
  await helpers.updateDetails({ name: "New name", description: "" });
  const latest = await repo.find<PartyTimelineChunk>(refs[0].chunkId);
  expect(latest.doc().entries[0]).toMatchObject({ type: "party.updated" });
  expect(timelineRefs(partyHandle.doc())).toEqual(refs);
});

test("restores a missing-chunk snapshot into the latest chunk and keeps it editable after rollover", async ({
  onTestFinished,
}) => {
  const { partyHandle, repo, helpers } = createPartyHelpers();
  onTestFinished(() => repo.shutdown());
  appWorkerMock.recalculateBalances.mockResolvedValue(true);
  const expense = await helpers.addExpenseToParty(createExpenseInput());
  await helpers.removeExpense(expense.id);
  const timeline = await repo.find<PartyTimelineChunk>(timelineRefs(partyHandle.doc())[0].chunkId);
  const deletion = timeline.doc().entries[0];

  if (deletion.type !== "expense.deleted") throw new Error("Missing deletion");
  partyHandle.change((doc) => {
    doc.chunkRefs = [];
  });
  const next = await helpers.addExpenseToParty(createExpenseInput());
  const fallback = await repo.find<PartyExpenseChunk>(decodeExpenseId(next.id).chunkId);
  await helpers.restoreExpense(deletion.snapshot);
  expect(fallback.doc().expenses[0].id).toBe(expense.id);
  fallback.change((doc) => {
    doc.maxSize = 2;
  });
  await helpers.addExpenseToParty(createExpenseInput());
  expect(await helpers.restoreExpense(deletion.snapshot)).toBe(false);
  await helpers.updateExpense({ ...expense, name: "Edited after restore" });
  expect(fallback.doc().expenses[0].name).toBe("Edited after restore");
  await helpers.removeExpense(expense.id);
  expect(fallback.doc().expenses).toHaveLength(1);
});

test.for(["together", "staggered"])(
  "keeps the edited second restore when peers sync %s",
  async (delivery, { onTestFinished }) => {
    const { helpers, repo, partyHandle } = createPartyHelpers();
    const peer = new Repo({ network: [] });
    onTestFinished(async () => {
      await Promise.all([repo.shutdown(), peer.shutdown()]);
    });
    appWorkerMock.recalculateBalances.mockResolvedValue(true);
    const expense = await helpers.addExpenseToParty(createExpenseInput());
    await helpers.removeExpense(expense.id);
    const history = await repo.find<PartyTimelineChunk>(timelineRefs(partyHandle.doc())[0].chunkId);
    const deletion = history.doc().entries[0];

    if (deletion.type !== "expense.deleted") throw new Error("Missing deletion");
    const chunk = await repo.find<PartyExpenseChunk>(decodeExpenseId(expense.id).chunkId);

    const peerParty = peer.import<Party>(save(partyHandle.doc()), {
      docId: partyHandle.documentId,
    });

    const peerChunk = peer.import<PartyExpenseChunk>(save(chunk.doc()), {
      docId: chunk.documentId,
    });

    peer.import<PartyTimelineChunk>(save(history.doc()), { docId: history.documentId });
    const other = getPartyHelpers(peer, peerParty);
    await helpers.restoreExpense(deletion.snapshot);
    await other.restoreExpense(deletion.snapshot);
    const preview = repo.clone(chunk);
    preview.merge(peerChunk);

    const secondIsLocal =
      getObjectId(preview.doc().expenses[1]) === getObjectId(chunk.doc().expenses[0]);

    const edited = {
      ...(secondIsLocal ? chunk : peerChunk).doc().expenses[0],
      paidBy: { alice: 2400 },
    };

    await (secondIsLocal ? helpers : other).updateExpense({
      ...edited,
      __hash: calculateExpenseHash(edited),
    });
    const [first, second] = secondIsLocal ? [peerChunk, chunk] : [chunk, peerChunk];
    second.merge(first);
    expect(second.doc().expenses.map((item) => item.paidBy.alice)).toEqual([1000, 2400]);
    first.merge(delivery === "staggered" ? preview : second);
    await flushPromises();
    chunk.merge(peerChunk);
    peerChunk.merge(chunk);

    for (const handle of [chunk, peerChunk]) {
      expect(handle.doc().expenses).toMatchObject([
        { id: expense.id, paidBy: { alice: 2400 }, __hash: calculateExpenseHash(edited) },
      ]);
    }
  },
);
