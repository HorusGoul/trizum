import { useSuspenseDocument } from "#src/lib/automerge/suspense-hooks.js";
import {
  createExpenseId,
  calculateExpenseHash,
  type Expense,
  decodeExpenseId,
  applyExpenseDiff,
} from "#src/models/expense.js";
import type {
  Party,
  PartyExpenseChunk,
  PartyExpenseChunkBalances,
  PartyExpenseChunkRef,
  PartyParticipant,
} from "#src/models/party.js";
import { useRepo } from "#src/lib/automerge/useRepo.ts";
import type { DocHandle, Repo, DocumentId } from "@automerge/automerge-repo/slim";
import { deleteAt, insertAt, isValidDocumentId } from "@automerge/automerge-repo/slim";
import { useParams } from "@trizum/router";
import { getLogger } from "#src/lib/log.ts";
import { createDebtTransferExpenses } from "#src/lib/debtTransfer.ts";
import { appWorker } from "#src/lib/appWorker/client.ts";
import { createKeyedCoalescedQueue } from "#src/lib/coalescedQueue.ts";
import {
  copyExpenseTemplate,
  ExpenseTemplateLimitError,
  getFirstExpenseTemplateId,
  MAX_EXPENSE_TEMPLATES,
  type ExpenseTemplate,
} from "#src/models/expenseTemplate.ts";

const logger = getLogger("hooks", "useParty");

export interface AddExpenseToPartyOptions {
  /** Milliseconds since the epoch to encode in the expense ULID. Defaults to now. */
  idTimestamp?: number;
}

export function useParty(partyId: string) {
  if (!isValidDocumentId(partyId)) throw new Error("Malformed Party ID");

  const [party, handle] = useSuspenseDocument<Party>(partyId, {
    required: true,
  });

  const repo = useRepo();

  const helpers = getPartyHelpers(repo, handle);

  async function __dev_createTestExpenses() {
    const promptAnswer = window.prompt("How many test expenses to create?");

    if (!promptAnswer) {
      logger.debug("No prompt answer");

      return;
    }

    const amount = parseInt(promptAnswer ?? "0");

    logger.debug("Creating test expenses", { amount });

    const participants = Object.keys(party.participants);

    await Promise.all(
      Array.from({ length: amount }, (_, index) => {
        const expenseNumber = index + 1;
        logger.debug("Creating test expense {index}", { index: expenseNumber });

        return helpers.addExpenseToParty({
          name: `Test Expense ${expenseNumber}`,
          paidAt: new Date(),
          shares: {
            [participants.at(0)!]: {
              type: "divide",
              value: 1,
            },
            [participants.at(1)!]: {
              type: "divide",
              value: 1,
            },
          },
          photos: [],
          paidBy: {
            [participants.at(0)!]: 100,
          },
        });
      }),
    );
  }

  return {
    party,
    partyId,
    isLoading: handle.inState(["loading"]),
    ...helpers,
    dev: {
      createTestExpenses: __dev_createTestExpenses,
    },
  };
}

export function useCurrentParty() {
  const partyId = useParams({
    strict: false,
    select: (params) => params.partyId,
  });

  if (!partyId) {
    throw new Error("No Party ID found in URL");
  }

  return useParty(partyId);
}

/**
 * What the participants settings form changed for one participant. For an existing one, a
 * field that is left out is not written; `isArchived: false` unarchives.
 */
/** An edit to someone already in the party: only the fields the user changed. */
export type PartyParticipantChange = Partial<Pick<PartyParticipant, "name" | "isArchived">>;

/** What the participants settings form changed. */
export interface PartyParticipantsUpdate {
  added?: PartyParticipant[];
  updated?: Record<PartyParticipant["id"], PartyParticipantChange>;
}

export function createPartyHelperFactory(
  worker: Pick<typeof appWorker, "recalculateBalances"> = appWorker,
) {
  const recalculatePartyBalances = createKeyedCoalescedQueue<Party["id"], boolean>({
    run: (partyId) => worker.recalculateBalances(partyId),
    recover: () => false,
  });

  function getPartyHelpers(repo: Repo, handle: DocHandle<Party>) {
    async function recalculateBalances() {
      return recalculatePartyBalances(handle.documentId);
    }

    function scheduleRecalculateBalances() {
      void recalculateBalances();
    }

    async function updateDetails(values: Pick<Party, "name" | "symbol" | "description">) {
      handle.change((doc) => {
        doc.name = values.name;
        doc.symbol = values.symbol;
        doc.description = values.description;
      });
      await repo.flush([handle.documentId]);
    }

    /**
     * Saves the participants settings form. Pass only what the user changed:
     *
     * - `added`: people the user added in the form, inserted as given.
     * - `updated`: edits to people who were already in the party. Only the fields present
     *   (`name`, `isArchived`) are written, so a rename or archive synced from another device
     *   on anything else is kept. An edit to someone removed meanwhile is dropped rather than
     *   bringing them back.
     *
     * Participants left out are never touched or removed, and profile details such as phone or
     * payment methods are never written back from a stale copy.
     */
    function updateParticipants({ added = [], updated = {} }: PartyParticipantsUpdate) {
      handle.change((doc) => {
        for (const participant of added) {
          // Someone with this ID is already there, for example from an earlier save.
          if (doc.participants[participant.id]) continue;

          const inserted: PartyParticipant = { id: participant.id, name: participant.name };

          if (participant.isArchived) inserted.isArchived = true;

          if (participant.phone) inserted.phone = participant.phone;

          if (participant.avatarId) inserted.avatarId = participant.avatarId;

          if (participant.paymentMethods !== undefined) {
            inserted.paymentMethods = { ...participant.paymentMethods };
          }

          doc.participants[participant.id] = inserted;
        }

        for (const [id, change] of Object.entries(updated)) {
          const current = doc.participants[id];

          if (!current) continue;

          if (change.name !== undefined && current.name !== change.name) {
            current.name = change.name;
          }

          if ("isArchived" in change) {
            if (change.isArchived) {
              if (current.isArchived !== true) current.isArchived = true;
            } else if (current.isArchived !== undefined) {
              delete current.isArchived;
            }
          }
        }
      });
    }

    function setParticipantDetails(
      participantId: PartyParticipant["id"],
      details: Partial<
        Pick<
          PartyParticipant,
          | "phone"
          | "paymentMethods"
          | "personalMode"
          | "avatarId"
          | "balancesSortedBy"
          | "alwaysUseDefaultExpenseTemplate"
        >
      >,
    ) {
      handle.change((doc) => {
        const participant = doc.participants[participantId];

        if (!participant) {
          return;
        }

        for (const key in details) {
          // SAFETY: The enumerated keys come from the typed details update object; for-in erases its property union.
          const value = details[key as keyof typeof details];

          if (value === undefined) {
            // SAFETY: Only optional participant detail fields from the details object are deleted here.
            delete participant[key as keyof typeof participant];
          } else {
            // @ts-expect-error -- idk tbh
            participant[key] = value;
          }
        }
      });
    }

    function saveExpenseTemplate(template: ExpenseTemplate) {
      handle.change((doc) => {
        if (!doc.expenseTemplates) {
          doc.expenseTemplates = {};
        }

        const isNewTemplate = !doc.expenseTemplates[template.id];

        if (isNewTemplate && Object.keys(doc.expenseTemplates).length >= MAX_EXPENSE_TEMPLATES) {
          throw new ExpenseTemplateLimitError();
        }

        doc.expenseTemplates[template.id] = copyExpenseTemplate(template);

        if (doc.onlyUseCustomExpenseTemplates && !doc.defaultExpenseTemplateId) {
          doc.defaultExpenseTemplateId = template.id;
        }
      });
    }

    function deleteExpenseTemplate(templateId: ExpenseTemplate["id"]) {
      handle.change((doc) => {
        if (!doc.expenseTemplates?.[templateId]) {
          return;
        }

        delete doc.expenseTemplates[templateId];
        const firstRemainingTemplateId = getFirstExpenseTemplateId(doc.expenseTemplates);

        if (!firstRemainingTemplateId) {
          delete doc.defaultExpenseTemplateId;
          delete doc.onlyUseCustomExpenseTemplates;

          return;
        }

        if (doc.defaultExpenseTemplateId === templateId) {
          if (doc.onlyUseCustomExpenseTemplates) {
            doc.defaultExpenseTemplateId = firstRemainingTemplateId;
          } else {
            delete doc.defaultExpenseTemplateId;
          }
        }
      });
    }

    function setOnlyUseCustomExpenseTemplates(
      onlyUseCustomTemplates: boolean,
      fallbackTemplateId?: ExpenseTemplate["id"],
    ) {
      handle.change((doc) => {
        if (!onlyUseCustomTemplates) {
          delete doc.onlyUseCustomExpenseTemplates;

          return;
        }

        const hasFallbackTemplate = Boolean(
          fallbackTemplateId && doc.expenseTemplates?.[fallbackTemplateId],
        );

        const nextDefaultTemplateId =
          doc.defaultExpenseTemplateId && doc.expenseTemplates?.[doc.defaultExpenseTemplateId]
            ? doc.defaultExpenseTemplateId
            : hasFallbackTemplate
              ? fallbackTemplateId
              : getFirstExpenseTemplateId(doc.expenseTemplates);

        if (!nextDefaultTemplateId) {
          delete doc.onlyUseCustomExpenseTemplates;
          delete doc.defaultExpenseTemplateId;

          return;
        }

        doc.onlyUseCustomExpenseTemplates = true;
        doc.defaultExpenseTemplateId = nextDefaultTemplateId;
      });
    }

    function setDefaultExpenseTemplate(templateId?: ExpenseTemplate["id"]) {
      handle.change((doc) => {
        if (!templateId) {
          const firstTemplateId = doc.onlyUseCustomExpenseTemplates
            ? getFirstExpenseTemplateId(doc.expenseTemplates)
            : undefined;

          if (firstTemplateId) {
            doc.defaultExpenseTemplateId = firstTemplateId;
          } else {
            delete doc.defaultExpenseTemplateId;
          }

          return;
        }

        if (!doc.expenseTemplates?.[templateId]) {
          return;
        }

        doc.defaultExpenseTemplateId = templateId;
      });
    }

    function createChunk() {
      const party = handle.doc();

      // SAFETY: Repo.create allocates the document ID; the first change replaces this placeholder before the handle is exposed.
      const chunkHandle = repo.create<PartyExpenseChunk>({
        id: "" as DocumentId,
        type: "expenseChunk",
        createdAt: new Date(),
        expenses: [],
        maxSize: 500,
        partyId: party.id,
      });

      chunkHandle.change((doc) => (doc.id = chunkHandle.documentId));

      // SAFETY: Repo.create allocates the document ID; the first change replaces this placeholder before the handle is exposed.
      const balancesHandle = repo.create<PartyExpenseChunkBalances>({
        id: "" as DocumentId,
        type: "expenseChunkBalances",
        balances: {},
        partyId: party.id,
      });

      balancesHandle.change((doc) => (doc.id = balancesHandle.documentId));

      const chunkRef: PartyExpenseChunkRef = {
        chunkId: chunkHandle.documentId,
        createdAt: new Date(),
        balancesId: balancesHandle.documentId,
      };

      return [chunkRef, chunkHandle] as const;
    }

    /**
     * @param options.idTimestamp When the expense was logged, for its ULID. Leave it out to use
     * the current time; imports pass the original date so the ID keeps a realistic logging time.
     */
    async function addExpenseToParty(
      expense: Omit<Expense, "id" | "__hash">,
      options: AddExpenseToPartyOptions = {},
    ): Promise<Expense> {
      const party = handle.doc();

      if (!party) {
        throw new Error("Party not found, this should not happen");
      }

      // Last chunk is the most recent one, so should be indexed at 0
      let lastChunkRef = party.chunkRefs.at(0);

      if (!lastChunkRef) {
        // Create a new chunk if there is none
        const [chunkRef] = createChunk();
        lastChunkRef = chunkRef;
      }

      let lastChunkHandle = await repo.find<PartyExpenseChunk>(lastChunkRef.chunkId);
      let lastChunk = lastChunkHandle.doc();

      if (!lastChunk) {
        throw new Error("Chunk not found, this should not happen");
      }

      if (lastChunk.expenses.length >= lastChunk.maxSize) {
        // Create a new chunk if the last one is full
        const [chunkRef, handle] = createChunk();
        lastChunkRef = chunkRef;
        lastChunkHandle = handle;
        lastChunk = lastChunkHandle.doc();

        if (!lastChunk) {
          throw new Error("Chunk not found, this should not happen");
        }
      }

      const expenseWithId = {
        ...expense,
        id: createExpenseId(lastChunkRef.chunkId, options.idTimestamp),
      };

      const expenseWithHash = {
        ...expenseWithId,
        __hash: calculateExpenseHash({
          ...expenseWithId,
          __hash: "",
        }),
      };

      lastChunkHandle.change((doc) => {
        insertAt(doc.expenses, 0, expenseWithHash);
      });

      handle.change((party) => {
        let existingLastChunkRef = party.chunkRefs.find(
          (chunkRef) => chunkRef.chunkId === lastChunk.id,
        );

        if (!existingLastChunkRef) {
          existingLastChunkRef = lastChunkRef;
          insertAt(party.chunkRefs, 0, existingLastChunkRef);
        }
      });

      scheduleRecalculateBalances();

      return expenseWithHash;
    }

    async function updateExpense(expense: Expense) {
      const party = handle.doc();

      if (!party) {
        throw new Error("Party not found, this should not happen");
      }

      const { chunkId } = decodeExpenseId(expense.id);

      const chunkRef = party.chunkRefs.find((chunk) => chunk.chunkId === chunkId);

      if (!chunkRef) {
        throw new Error("Chunk not found, this should not happen");
      }

      const chunkHandle = await repo.find<PartyExpenseChunk>(chunkRef.chunkId);
      const chunk = chunkHandle.doc();

      if (!chunk) {
        throw new Error("Chunk not found, this should not happen");
      }

      chunkHandle.change((doc) => {
        const expenseEntry = doc.expenses.find((e) => e.id === expense.id);

        if (!expenseEntry) {
          throw new Error("Expense not found, this should not happen");
        }

        applyExpenseDiff(expenseEntry, expense);

        delete expenseEntry.__editCopy;
        delete expenseEntry.__editCopyLastUpdatedAt;
      });

      scheduleRecalculateBalances();
    }

    async function removeExpense(expenseId: Expense["id"]) {
      const party = handle.doc();

      if (!party) {
        throw new Error("Party not found, this should not happen");
      }

      const { chunkId } = decodeExpenseId(expenseId);

      const chunkRef = party.chunkRefs.find((chunk) => chunk.chunkId === chunkId);

      if (!chunkRef) {
        throw new Error("Chunk not found, this should not happen");
      }

      const chunkHandle = await repo.find<PartyExpenseChunk>(chunkRef.chunkId);
      const chunk = chunkHandle.doc();

      if (!chunk) {
        throw new Error("Chunk not found, this should not happen");
      }

      chunkHandle.change((doc) => {
        const expenseIndex = doc.expenses.findIndex((e) => e.id === expenseId);

        if (expenseIndex === -1) {
          throw new Error("Expense not found, this should not happen");
        }

        deleteAt(doc.expenses, expenseIndex);
      });

      scheduleRecalculateBalances();

      return true;
    }

    async function transferDebtToParty({
      destinationPartyId,
      originDebtorId,
      originCreditorId,
      destinationDebtorId,
      destinationCreditorId,
      amount,
      paidAt,
      originExpenseName,
      destinationExpenseName,
    }: {
      destinationPartyId: Party["id"];
      originDebtorId: PartyParticipant["id"];
      originCreditorId: PartyParticipant["id"];
      destinationDebtorId: PartyParticipant["id"];
      destinationCreditorId: PartyParticipant["id"];
      amount: number;
      paidAt: Date;
      originExpenseName: string;
      destinationExpenseName: string;
    }) {
      const originParty = handle.doc();

      if (!originParty) {
        throw new Error("Party not found, this should not happen");
      }

      if (destinationPartyId === originParty.id) {
        throw new Error("Cannot transfer debt to the same party");
      }

      if (!originParty.participants[originDebtorId]) {
        throw new Error("Origin debtor not found");
      }

      if (!originParty.participants[originCreditorId]) {
        throw new Error("Origin creditor not found");
      }

      const destinationHandle = await repo.find<Party>(destinationPartyId);
      const destinationParty = destinationHandle.doc();

      if (!destinationParty) {
        throw new Error("Destination party not found");
      }

      if (destinationParty.currency !== originParty.currency) {
        throw new Error("Cannot transfer debt between parties with different currencies");
      }

      if (!destinationParty.participants[destinationDebtorId]) {
        throw new Error("Destination debtor not found");
      }

      if (!destinationParty.participants[destinationCreditorId]) {
        throw new Error("Destination creditor not found");
      }

      const destinationHelpers = getPartyHelpers(repo, destinationHandle);

      const { originExpense, destinationExpense } = createDebtTransferExpenses({
        amount,
        originDebtorId,
        originCreditorId,
        destinationDebtorId,
        destinationCreditorId,
        paidAt,
        originExpenseName,
        destinationExpenseName,
      });

      const createdDestinationExpense =
        await destinationHelpers.addExpenseToParty(destinationExpense);

      try {
        const createdOriginExpense = await addExpenseToParty(originExpense);

        return {
          originExpense: createdOriginExpense,
          destinationExpense: createdDestinationExpense,
        };
      } catch (error) {
        try {
          await destinationHelpers.removeExpense(createdDestinationExpense.id);
        } catch (rollbackError) {
          logger.error("Failed to rollback destination debt transfer expense", {
            rollbackError,
            destinationExpenseId: createdDestinationExpense.id,
            destinationPartyId,
          });
        }

        throw error;
      }
    }

    return {
      updateDetails,
      updateParticipants,
      setParticipantDetails,
      saveExpenseTemplate,
      deleteExpenseTemplate,
      setOnlyUseCustomExpenseTemplates,
      setDefaultExpenseTemplate,
      addExpenseToParty,
      transferDebtToParty,
      updateExpense,
      removeExpense,
      recalculateBalances,
    };
  }

  return getPartyHelpers;
}

export const getPartyHelpers = createPartyHelperFactory();
