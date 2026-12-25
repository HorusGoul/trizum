import { getExpenseConversionFields } from "../lib/currencyConversion";
import type { DocHandle, DocumentId, Repo } from "@automerge/automerge-repo/slim";
import type { Party } from "./party";
import type { PartyList } from "./partyList";
import { getPartyHelpers } from "#src/hooks/useParty.ts";
import { getMediaFileHelpers } from "#src/hooks/useMediaFileActions.ts";
import type { MediaFile } from "./media";
import { compressionPresets } from "#src/lib/imageCompression.ts";
import { getLogger } from "#src/lib/log.ts";
import { withTricountTimeout } from "#src/lib/tricount.ts";
import { assertValidExpenseTransferFields } from "./expense";
import type { MigrationData } from "./migrationData";
import { t } from "@lingui/core/macro";

export type { MigrationData } from "./migrationData";

const logger = getLogger("models", "migration");

export class AttachmentImportError extends Error {}

interface CreatePartyFromMigrationDataParams {
  repo: Repo;
  data: MigrationData;
  importAttachments?: boolean;
  /**
   * The profile to list the finished party in. It has no participant until the user picks
   * who they are, but it stays reachable from home if they leave before that.
   */
  partyListHandle?: DocHandle<PartyList>;
  onProgress?: ({ name, progress }: { name: string; progress: number }) => void;
}

export async function createPartyFromMigrationData({
  repo,
  data,
  importAttachments = false,
  partyListHandle,
  onProgress,
}: CreatePartyFromMigrationDataParams) {
  for (const expense of data.expenses) {
    try {
      assertValidExpenseTransferFields(expense);
    } catch (error) {
      throw new Error(
        `Error importing expense ${expense.name}: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
    }
  }

  const { createMediaFile } = getMediaFileHelpers(repo);

  // SAFETY: Repo.create allocates the document ID; the first change replaces this placeholder before the handle is exposed.
  // SAFETY: Migration participants carry the party participant fields; avatar IDs are rewritten to created media document IDs below.
  const party: Party = {
    id: "" as DocumentId,
    type: "party",
    name: data.party.name,
    description: data.party.description,
    currency: data.party.currency,
    participants: data.party.participants as Party["participants"],
    chunkRefs: [],
  };

  if (data.party.symbol !== undefined) {
    party.symbol = data.party.symbol;
  }

  const handle = repo.create<Party>(party);
  handle.change((doc) => (doc.id = handle.documentId));
  const partyId = handle.documentId;

  // Import photos
  const photoMap = new Map<string, MediaFile["id"]>();

  const photoCount = importAttachments ? data.photos.length : 0;
  const totalItems = photoCount + data.expenses.length;

  if (photoCount > 0) {
    try {
      let importedPhotoCount = 0;

      const reportPhotos = () =>
        onProgress?.({
          name: t`Importing attachments (${importedPhotoCount} of ${photoCount})`,
          progress: importedPhotoCount / totalItems,
        });

      reportPhotos();

      await Promise.all(
        data.photos.map(async (photo) => {
          const blob = await withTricountTimeout(async (signal) => {
            const response = await fetch(photo.url, { signal });

            if (!response.ok) {
              const status = response.status;
              throw new Error(
                t({
                  comment:
                    "Error shown when a receipt attachment download fails during a Tricount import. HTTP status is a technical error code.",
                  message: `Could not import attachment (HTTP ${status})`,
                }),
              );
            }

            return response.blob();
          });

          const [mediaFileId] = await createMediaFile(
            blob,
            {
              partyId,
            },
            compressionPresets.balanced,
          );

          photoMap.set(photo.id, mediaFileId);
          importedPhotoCount += 1;

          reportPhotos();
        }),
      );
    } catch (error) {
      logger.error("Failed to import photos during migration", { error });
      throw new AttachmentImportError(
        `Error importing photos: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
    }
  }

  const helpers = getPartyHelpers(repo, handle, { skipTimeline: true });

  // Expenses from oldest to newest
  data.expenses.sort((a, b) => new Date(a.paidAt).getTime() - new Date(b.paidAt).getTime());

  await importExpenseAtIndex(0);

  if (partyListHandle) {
    // The party must be stored before the profile points at it. Other documents the repo
    // has open may be unavailable, which would make flushing everything throw.
    await repo.flush([
      partyId,
      ...handle.doc().chunkRefs.flatMap(({ chunkId, balancesId }) => [chunkId, balancesId]),
      ...photoMap.values(),
    ]);
    await listParty(partyListHandle);
  }

  // Opening the party from home doesn't calculate its balances.
  if (data.expenses.length > 0) await helpers.recalculateBalances();

  async function listParty(listHandle: DocHandle<PartyList>) {
    listHandle.change((list) => {
      list.parties[partyId] = true;

      if (!list.lastUsedAt) list.lastUsedAt = {};
      list.lastUsedAt[partyId] = Date.now();
    });

    try {
      await repo.flush([listHandle.documentId]);
    } catch (error) {
      // Trying again imports a new copy, so this one must not stay listed.
      listHandle.change((list) => {
        delete list.parties[partyId];
        delete list.lastUsedAt?.[partyId];
      });
      throw error;
    }
  }

  async function importExpenseAtIndex(index: number): Promise<void> {
    const expense = data.expenses[index];

    if (!expense) {
      return;
    }

    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });

    const paidAt = new Date(expense.paidAt);

    const expenseToAdd: Parameters<typeof helpers.addExpenseToParty>[0] = {
      name: expense.name,
      isTransfer: expense.isTransfer ?? false,
      ...getExpenseConversionFields(expense),
      paidAt,
      shares: expense.shares,
      paidBy: expense.paidBy,
      photos: expense.photos
        .map((photoId) => photoMap.get(photoId))
        .filter((photoId): photoId is MediaFile["id"] => !!photoId),
    };

    if (expense.transferKind !== undefined) {
      expenseToAdd.transferKind = expense.transferKind;
    }

    await helpers
      .addExpenseToParty(
        expenseToAdd,
        // Keep the original date in the ULID so imported history reads as logged back then.
        { idTimestamp: getImportedExpenseIdTimestamp(paidAt) },
      )
      .catch((error) => {
        logger.error("Failed to import migrated expense", {
          error,
          expenseName: expense.name,
        });
        throw new Error(
          `Error importing expense ${expense.name}: ${error instanceof Error ? error.message : "Unknown error"}`,
        );
      });

    const expenseName = expense.name;
    const importedCount = index + 1;
    const expenseCount = data.expenses.length;
    onProgress?.({
      name: t`Imported ${expenseName} (${importedCount} of ${expenseCount})`,
      progress: (photoCount + importedCount) / totalItems,
    });

    await importExpenseAtIndex(index + 1);
  }

  return partyId;
}

/** A ULID needs a non-negative time; invalid or pre-1970 dates fall back to now. */
function getImportedExpenseIdTimestamp(paidAt: Date) {
  const time = paidAt.getTime();

  return Number.isFinite(time) && time >= 0 ? time : undefined;
}
