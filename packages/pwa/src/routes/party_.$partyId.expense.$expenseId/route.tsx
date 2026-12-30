import { resolveExpenseChunkId } from "#src/lib/expenseChunk.ts";
import { getDuplicateExpenseLink } from "#src/lib/duplicateExpense.ts";
import { canEditExpense } from "#src/lib/expenseEditor.ts";
import { ExpenseTimeline } from "#src/components/Timeline.tsx";
import { Suspense } from "react";
import { partyParent } from "#src/lib/routeParents.ts";
import { optionalSearchNumberSchema } from "#src/lib/routerSearch.ts";
import { Trans } from "@lingui/react/macro";
import { t } from "@lingui/core/macro";
import { findExpenseById, getExpenseTotalAmount } from "#src/models/expense.js";
import { isValidDocumentId } from "@automerge/automerge-repo/slim";
import { createFileRoute, useLocation, useNavigate, useRouter } from "@trizum/router";
import { FloatingHeader } from "@trizum/ui/FloatingHeader";
import { ButtonLink } from "@trizum/ui/ButtonLink";
import { BackButton } from "#src/components/BackButton.js";
import { ExpenseDeleteConfirmationDialog } from "#src/components/ExpenseDeleteConfirmationDialog.tsx";
import { MenuTrigger } from "react-aria-components";
import { IconButton } from "@trizum/ui/IconButton";
import { Popover } from "@trizum/ui/Popover";
import { Menu, MenuItem } from "@trizum/ui/Menu";
import { Icon } from "@trizum/ui/Icon";
import { documentCache, useSuspenseDocument } from "#src/lib/automerge/suspense-hooks.js";
import type { PartyExpenseChunk } from "#src/models/party.js";
import { guardParticipatingInParty } from "#src/lib/guards.js";
import { PartyPendingComponent } from "#src/components/PartyPendingComponent.tsx";
import { RouteMediaGallery } from "#src/components/RouteMediaGallery.tsx";
import { useRouteMediaGallery } from "#src/components/useRouteMediaGallery.ts";
import { useState } from "react";
import { markExpenseEditOpenedFromDetailState } from "../party_.$partyId.expense.$expenseId_.edit/-expenseEditRouteState.ts";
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
  const { expenseId, partyId, expense, isLoading } = useExpense(chunkId);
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

  const duplicateLink = getDuplicateExpenseLink(partyId, expense);

  return (
    <>
      <div className="flex min-h-full flex-col">
        <FloatingHeader title={expense.name} leading={<BackButton />}>
          <MenuTrigger>
            <IconButton icon="lucide.ellipsis" aria-label={t`Menu`} className="size-12 shrink-0" />
            <Popover placement="bottom end" offset={8}>
              <Menu>
                {canEditExpense(expense) && (
                  <MenuItem
                    href={{
                      to: "/party/$partyId/expense/$expenseId/edit",
                      params: { expenseId, partyId },
                      state: markExpenseEditOpenedFromDetailState,
                    }}
                  >
                    <Icon icon="lucide.pencil" className="mr-3 size-5" />
                    <Trans>Edit</Trans>
                  </MenuItem>
                )}
                {duplicateLink ? (
                  <MenuItem href={duplicateLink}>
                    <Icon icon="lucide.copy" width={20} height={20} className="mr-3" />
                    <span className="leading-tight">
                      <Trans>Duplicate</Trans>
                    </span>
                  </MenuItem>
                ) : null}
                <MenuItem
                  className="text-danger-600 dark:text-danger-400"
                  onAction={() => setIsDeleteDialogOpen(true)}
                >
                  <Icon icon="lucide.trash" width={20} height={20} className="mr-3" />
                  <span className="leading-tight">
                    <Trans>Delete</Trans>
                  </span>
                </MenuItem>
              </Menu>
            </Popover>
          </MenuTrigger>
        </FloatingHeader>

        <div className="px-safe-or-3.5 pb-safe-offset-5 container flex flex-col gap-5 pt-1">
          <div className="flex flex-col items-center gap-2 py-3 text-center">
            <Amount
              amount={getExpenseTotalAmount(expense)}
              originalAmount={expense.originalAmount}
            />
            <ExchangeRate {...expense} />
            <PaidAt {...expense} />
          </div>
          <Photos photos={expense.photos} onOpenGallery={openGallery} />
          <PaidBy {...expense} />
          <Shares {...expense} />
          <Suspense fallback={null}>
            <ExpenseTimeline expense={expense} />
          </Suspense>
        </div>

        {canEditExpense(expense) && (
          <div className="expense-actions px-safe-or-3.5 pb-safe-or-4 navigation-footer sticky bottom-0 z-10 container mt-auto pt-3">
            <ButtonLink
              size="lg"
              color="accent"
              className="gap-2 font-semibold"
              href={{
                to: "/party/$partyId/expense/$expenseId/edit",
                params: { expenseId, partyId },
                state: markExpenseEditOpenedFromDetailState,
              }}
            >
              <Icon icon="lucide.pencil" className="size-4" aria-hidden="true" />
              <Trans>Edit</Trans>
            </ButtonLink>
          </div>
        )}
      </div>

      <RouteMediaGallery
        photoIds={photos}
        galleryIndex={galleryIndex}
        onIndexChange={onIndexChange}
        onClose={closeGallery}
      />

      <ExpenseDeleteConfirmationDialog
        expense={isDeleteDialogOpen ? expense : undefined}
        onClose={() => setIsDeleteDialogOpen(false)}
        onDeleted={() => router.back()}
      />
    </>
  );
}

function useExpense(chunkId: PartyExpenseChunk["id"]) {
  const { partyId, expenseId } = Route.useParams();

  if (!isValidDocumentId(partyId)) throw new Error(t`Malformed Party ID`);

  const [chunk, handle] = useSuspenseDocument<PartyExpenseChunk>(chunkId);

  const expense = chunk && findExpenseById(chunk.expenses, expenseId)[0];

  return {
    partyId,
    expense,
    expenseId,
    isLoading: handle?.inState(["loading"]),
  };
}
