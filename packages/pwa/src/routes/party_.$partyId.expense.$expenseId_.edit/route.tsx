import { canEditExpense } from "#src/lib/expenseEditor.ts";
import { resolveExpenseChunkId } from "#src/lib/expenseChunk.ts";
import { parentAt } from "#src/lib/routeParents.ts";
import { expenseEditorSearchSchema } from "#src/lib/routerSearch.ts";
import { getFailureMessage } from "#src/lib/failureMessage.ts";
import { trackEvent } from "#src/lib/analytics.ts";
import { t } from "@lingui/core/macro";
import {
  ExpenseEditor,
  type ExpenseEditorFormValues,
  type ExpenseEditorRef,
} from "#src/components/ExpenseEditor.tsx";
import { RealtimeExpenseEditorPresence } from "#src/components/RealtimeExpenseEditorPresence.tsx";
import { useCurrentParty } from "#src/hooks/useParty.ts";
import { documentCache, useSuspenseDocument } from "#src/lib/automerge/suspense-hooks.ts";
import { guardParticipatingInParty } from "#src/lib/guards.ts";
import { getLogger } from "#src/lib/log.ts";
import { findExpenseById, calculateExpenseHash, type Expense } from "#src/models/expense.ts";
import type { PartyExpenseChunk } from "#src/models/party.ts";
import { type DocHandleChangePayload } from "@automerge/automerge-repo";
import { clone } from "@opentf/std";
import { createFileRoute, redirect, useLocation, useNavigate, useRouter } from "@trizum/router";
import { PartyPendingComponent } from "#src/components/PartyPendingComponent.tsx";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { RouteMediaGallery } from "#src/components/RouteMediaGallery.tsx";
import { useRouteCalculator } from "#src/components/useRouteCalculator.ts";
import { useRouteMediaGallery } from "#src/components/useRouteMediaGallery.ts";
import {
  applyExpenseEditDraftChange,
  createExpenseFromEditValues,
  getExpenseEditHash,
  getExpenseEditSession,
} from "./-expenseEditValues.ts";
import { hasExpenseEditOpenedFromDetailState } from "./-expenseEditRouteState.ts";
import { MissingExpense } from "../party_.$partyId.expense.$expenseId/-components/MissingExpense.tsx";
import { useAdvertising } from "#src/lib/advertising/AdvertisingContext.ts";

interface EditExpenseSearchParams {
  calculator?: string;
  media?: number;
}

export const Route = createFileRoute("/party_/$partyId/expense/$expenseId_/edit")({
  parent: ({ params }) => parentAt("/party/$partyId/expense/$expenseId", params),
  component: EditExpense,
  pendingComponent: PartyPendingComponent,

  validateSearch: (search): EditExpenseSearchParams => {
    return expenseEditorSearchSchema.parse(search);
  },

  async loader({ location, context, params: { expenseId, partyId } }) {
    const { party } = await guardParticipatingInParty(partyId, context, location);

    if (party.chunkRefs.length) {
      const chunkId = await resolveExpenseChunkId(context.repo, party, expenseId);

      // SAFETY: resolveExpenseChunkId returns an expense chunk ID from this party's chunkRefs.
      const chunk = (await documentCache.readAsync(context.repo, chunkId)) as
        | PartyExpenseChunk
        | undefined;

      const expense = chunk && findExpenseById(chunk.expenses, expenseId)[0];

      if (expense && canEditExpense(expense)) return { chunkId };
    }

    throw redirect({
      to: "/party/$partyId/expense/$expenseId",
      params: { partyId, expenseId },
      replace: true,
    });
  },
});

const logger = getLogger("routes", "EditExpense");

function EditExpense() {
  const { expense, ...editing } = useExpense();

  // Someone else can delete the expense while it is open here.
  if (!expense) return <MissingExpense partyId={editing.partyId} />;

  return <ExpenseEditForm savedExpense={expense} {...editing} />;
}

function ExpenseEditForm({
  savedExpense,
  expenseId,
  chunkId,
  partyId,
  onUpdateExpense,
  onChangeExpense,
  subscribeToExpenseChanges,
}: { savedExpense: Expense } & Omit<ReturnType<typeof useExpense>, "expense">) {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const router = useRouter();
  const currentLocation = useLocation();
  const { presentInterstitialOpportunity } = useAdvertising();

  function mergeSearchOptions<TOptions extends { search: Partial<EditExpenseSearchParams> }>(
    options: TOptions,
  ) {
    return {
      ...options,
      search: {
        ...search,
        ...options.search,
      },
    };
  }

  const { galleryIndex, openGallery, closeGallery, onIndexChange } = useRouteMediaGallery({
    mediaIndex: search.media,
    currentLocation,
    buildLocation: (options) =>
      router.buildLocation({ ...mergeSearchOptions(options), from: Route.fullPath }),
    navigate: (options) => void navigate(mergeSearchOptions(options)),
    history: router.history,
  });

  const { activeCalculatorId, openCalculator, closeCalculator } = useRouteCalculator({
    calculatorId: search.calculator,
    currentLocation,
    buildLocation: (options) =>
      router.buildLocation({ ...mergeSearchOptions(options), from: Route.fullPath }),
    navigate: (options) => void navigate(mergeSearchOptions(options)),
    history: router.history,
  });

  const session = getExpenseEditSession(savedExpense);
  const formValues = session.values;
  const draftContributorIds = useRef(session.draftContributorIds);
  const photos = formValues.photos;

  const editorRef = useRef<ExpenseEditorRef>(null);
  const currentHashRef = useRef(session.hash);

  const onChange = (
    previousValues: ExpenseEditorFormValues,
    currentValues: ExpenseEditorFormValues,
  ) => {
    const updatedExpense = createExpenseFromEditValues(savedExpense, currentValues);
    const hash = calculateExpenseHash(updatedExpense);

    if (hash === currentHashRef.current) {
      return;
    }

    currentHashRef.current = hash;

    onChangeExpense(previousValues, currentValues);
  };

  async function onSubmit(values: ExpenseEditorFormValues) {
    try {
      toast.loading(t`Updating expense...`, {
        id: "update-expense",
      });

      const updatedExpense = createExpenseFromEditValues(savedExpense, values);

      await onUpdateExpense(
        {
          ...updatedExpense,
          __hash: calculateExpenseHash(updatedExpense),
        },
        draftContributorIds.current,
      );

      if (hasExpenseEditOpenedFromDetailState(currentLocation.state)) {
        router.history.go(-1);
      } else {
        await navigate({
          to: "/party/$partyId/expense/$expenseId",
          replace: true,
          params: {
            partyId,
            expenseId,
          },
        });
      }

      requestAnimationFrame(() => presentInterstitialOpportunity());

      toast.success(t`Expense updated`, {
        id: "update-expense",
      });
    } catch (error) {
      logger.error("Failed to update expense", { error });
      toast.error(t`Failed to update expense`, {
        id: "update-expense",
        description: getFailureMessage(error),
      });
    }
  }

  useEffect(() => {
    return subscribeToExpenseChanges((updatedExpense) => {
      const next = getExpenseEditSession(updatedExpense);
      currentHashRef.current = next.hash;
      draftContributorIds.current = next.draftContributorIds;
      editorRef.current?.setValues(clone(next.values));
    });
  }, [subscribeToExpenseChanges]);

  const expenseName = formValues.name;

  return (
    <>
      <RealtimeExpenseEditorPresence expenseId={expenseId} chunkId={chunkId} />
      <ExpenseEditor
        mode="edit"
        title={t({ message: `Editing ${expenseName}` })}
        onSubmit={onSubmit}
        defaultValues={formValues}
        onChange={onChange}
        ref={editorRef}
        activeCalculatorId={activeCalculatorId}
        onCloseCalculator={closeCalculator}
        onOpenCalculator={openCalculator}
        onViewPhoto={openGallery}
      />
      <RouteMediaGallery
        photoIds={photos}
        galleryIndex={galleryIndex}
        onIndexChange={onIndexChange}
        onClose={closeGallery}
      />
    </>
  );
}

function useExpense() {
  const { partyId, expenseId } = Route.useParams();
  const { updateExpense, actorId } = useCurrentParty();

  const { chunkId } = Route.useLoaderData();

  const [chunk, handle] = useSuspenseDocument<PartyExpenseChunk>(chunkId, {
    required: true,
  });

  const [expense] = findExpenseById(chunk.expenses, expenseId);

  async function onUpdateExpense(expense: Expense, draftContributorIds: string[]) {
    const result = await updateExpense(expense, draftContributorIds);
    trackEvent("expense_updated");

    return result;
  }

  function onChangeExpense(
    previousValues: ExpenseEditorFormValues,
    currentValues: ExpenseEditorFormValues,
  ) {
    applyExpenseEditDraftChange(
      handle,
      expenseId,
      previousValues,
      currentValues,
      new Date(),
      actorId,
    );
  }

  function subscribeToExpenseChanges(callback: (expense: Expense) => void) {
    let prevHash = expense ? getExpenseEditHash(expense) : "";

    const handler = (payload: DocHandleChangePayload<PartyExpenseChunk>) => {
      const [expense] = findExpenseById(payload.doc.expenses, expenseId);

      if (!expense) {
        return;
      }

      const currentHash = getExpenseEditHash(expense);

      if (currentHash === prevHash) {
        return;
      }

      prevHash = currentHash;

      callback(expense);
    };

    handle.on("change", handler);

    return () => {
      handle.off("change", handler);
    };
  }

  return {
    partyId,
    expense,
    expenseId,
    chunkId,
    isLoading: handle.inState(["loading"]),
    onChangeExpense,
    onUpdateExpense,
    subscribeToExpenseChanges,
  };
}
