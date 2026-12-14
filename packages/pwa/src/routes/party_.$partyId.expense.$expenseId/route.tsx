import { resolveExpenseChunkId } from "#src/lib/expenseChunk.ts";
import { ExpenseTimeline } from "#src/components/Timeline.tsx";
import { Suspense } from "react";
import { partyParent } from "#src/lib/routeParents.ts";
import { optionalSearchNumberSchema } from "#src/lib/routerSearch.ts";
import { trackEvent } from "#src/lib/analytics.ts";
import { Trans } from "@lingui/react/macro";
import { t } from "@lingui/core/macro";
import { findExpenseById, getExpenseTotalAmount } from "#src/models/expense.js";
import { isValidDocumentId } from "@automerge/automerge-repo/slim";
import { createFileRoute, useLocation, useNavigate, useRouter } from "@trizum/router";
import { BackButton } from "#src/components/BackButton.js";
import { MenuTrigger } from "react-aria-components";
import { Popover } from "@trizum/ui/Popover";
import { IconButton } from "@trizum/ui/IconButton";
import { Menu, MenuItem } from "@trizum/ui/Menu";
import { Icon } from "@trizum/ui/Icon";
import { documentCache, useSuspenseDocument } from "#src/lib/automerge/suspense-hooks.js";
import type { PartyExpenseChunk } from "#src/models/party.js";
import { toast } from "sonner";
import { guardParticipatingInParty } from "#src/lib/guards.js";
import { useCurrentParty } from "#src/hooks/useParty.ts";
import { PartyPendingComponent } from "#src/components/PartyPendingComponent.tsx";
import { RouteMediaGallery } from "#src/components/RouteMediaGallery.tsx";
import { useRouteMediaGallery } from "#src/components/useRouteMediaGallery.ts";
import { closeRouteState } from "#src/lib/navigationHistory.ts";
import { getLogger } from "#src/lib/log.ts";
import { useState } from "react";
import { markExpenseEditOpenedFromDetailState } from "../party_.$partyId.expense.$expenseId_.edit/-expenseEditRouteState.ts";
import { ExpenseDeleteConfirmationDialog } from "./-components/ExpenseDeleteConfirmationDialog.tsx";
import { Amount } from "./-components/Amount.js";
import { MissingExpense } from "./-components/MissingExpense.tsx";
import { PaidAt } from "./-components/PaidAt.js";
import { ExchangeRate } from "./-components/ExchangeRate";
import { PaidBy } from "./-components/PaidBy.js";
import { Photos } from "./-components/Photos.js";
import { Shares } from "./-components/Shares.js";

interface ExpenseSearchParams {
  media?: number;
}

const logger = getLogger("routes", "ExpenseDetail");

export const Route = createFileRoute("/party_/$partyId/expense/$expenseId")({
  parent: partyParent,
  component: ExpenseById,
  pendingComponent: PartyPendingComponent,

  validateSearch: (search): ExpenseSearchParams => {
    const media = search.media;

    return {
      media: optionalSearchNumberSchema.parse(media),
    };
  },

  async loader({ context, params: { expenseId, partyId }, location }) {
    const { party } = await guardParticipatingInParty(partyId, context, location);

    if (!party.chunkRefs.length) return { chunkId: null };

    const chunkId = await resolveExpenseChunkId(context.repo, party, expenseId);
    await documentCache.readAsync(context.repo, chunkId);

    return { chunkId };
  },
});

function ExpenseById() {
  const { chunkId } = Route.useLoaderData();
  const { partyId } = Route.useParams();

  if (!chunkId) return <MissingExpense partyId={partyId} />;

  return <ExpenseInChunk chunkId={chunkId} />;
}

function ExpenseInChunk({ chunkId }: { chunkId: PartyExpenseChunk["id"] }) {
  const { expenseId, partyId, expense, onDeleteExpense, isLoading } = useExpense(chunkId);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const router = useRouter();
  const currentLocation = useLocation();

  const photos = expense?.photos ?? [];

  const { galleryIndex, openGallery, closeGallery, onIndexChange } = useRouteMediaGallery({
    mediaIndex: search.media,
    currentLocation,
    buildLocation: (options) => router.buildLocation({ ...options, from: Route.fullPath }),
    navigate: (options) => void navigate(options),
    history: router.history,
  });

  if (isLoading) {
    return null;
  }

  if (!expense) {
    return <MissingExpense partyId={partyId} />;
  }

  return (
    <>
      <div className="flex min-h-full flex-col">
        <div className="mt-safe container flex h-16 items-center px-2">
          <BackButton />
          <h1 className="max-h-12 truncate px-4 text-xl font-medium">{expense.name}</h1>
          <div className="flex-1" />
          <MenuTrigger>
            <IconButton icon="lucide.ellipsis-vertical" aria-label={t`Menu`} className="shrink-0" />
            <Popover placement="bottom end" offset={8}>
              <Menu>
                {!expense.isTransfer && (
                  <MenuItem
                    href={{
                      to: "/party/$partyId/expense/$expenseId/edit",
                      params: {
                        expenseId,
                        partyId,
                      },
                      state: markExpenseEditOpenedFromDetailState,
                    }}
                  >
                    <Icon icon="lucide.pencil" width={20} height={20} className="mr-3" />
                    <span className="h-3.5 leading-none">
                      <Trans>Edit</Trans>
                    </span>
                  </MenuItem>
                )}
                <MenuItem onAction={() => setIsDeleteDialogOpen(true)}>
                  <Icon icon="lucide.trash" width={20} height={20} className="mr-3" />
                  <span className="h-3.5 leading-none">
                    <Trans>Delete</Trans>
                  </span>
                </MenuItem>
              </Menu>
            </Popover>
          </MenuTrigger>
        </div>

        <div className="container flex flex-col gap-4 px-4 pt-4">
          <Amount amount={getExpenseTotalAmount(expense)} originalAmount={expense.originalAmount} />
          <PaidBy {...expense} />
          <PaidAt {...expense} />
          <ExchangeRate {...expense} />
          <Photos photos={expense.photos} onOpenGallery={openGallery} />
          <Shares {...expense} />
          <Suspense fallback={null}>
            <ExpenseTimeline expense={expense} />
          </Suspense>
        </div>

        <div className="h-16 shrink-0" />
      </div>

      <RouteMediaGallery
        photoIds={photos}
        galleryIndex={galleryIndex}
        onIndexChange={onIndexChange}
        onClose={closeGallery}
      />

      <ExpenseDeleteConfirmationDialog
        transferKind={expense.transferKind}
        isOpen={isDeleteDialogOpen}
        onConfirmAction={onDeleteExpense}
        onOpenChange={setIsDeleteDialogOpen}
      />
    </>
  );
}

function useExpense(chunkId: PartyExpenseChunk["id"]) {
  const { history } = useRouter();
  const { partyId, expenseId } = Route.useParams();
  const currentLocation = useLocation();
  const navigate = useNavigate();

  if (!isValidDocumentId(partyId)) throw new Error(t`Malformed Party ID`);

  const [chunk, handle] = useSuspenseDocument<PartyExpenseChunk>(chunkId);

  const { removeExpense } = useCurrentParty();

  const expense = chunk && findExpenseById(chunk.expenses, expenseId)[0];

  async function onDeleteExpense() {
    if (expenseId === undefined) return;

    try {
      await removeExpense(expenseId);
    } catch (error) {
      logger.error("Failed to delete expense", { error });
      toast.error(t`Failed to delete expense. Please try again.`);

      return;
    }

    closeRouteState(currentLocation, history, () => {
      void navigate({
        href: `/party/${partyId}`,
        replace: true,
      });
    });
    trackEvent("expense_deleted");
    toast.success(t`Expense deleted`);
  }

  return {
    partyId,
    onDeleteExpense,
    expense,
    expenseId,
    isLoading: handle?.inState(["loading"]),
  };
}
