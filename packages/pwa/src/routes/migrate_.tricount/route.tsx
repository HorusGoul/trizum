import { PartyEntrySheet } from "#src/components/PartyEntrySheet.tsx";
import { parentAt } from "#src/lib/routeParents.ts";
import { trackEvent } from "#src/lib/analytics.ts";
import { t } from "@lingui/core/macro";
import { createFileRoute } from "@trizum/router";
import { use, useEffect, useState } from "react";
import { ModalSheetNavigationContext } from "@trizum/ui/modalSheetNavigation";
import { usePartyListDocument } from "#src/hooks/usePartyList.ts";
import {
  AttachmentImportError,
  createPartyFromMigrationData,
  type MigrationData,
} from "#src/models/migration.ts";
import { trizumApiClient } from "#src/lib/trizumApiClient.ts";
import { extractTricountId } from "#src/lib/tricount.ts";
import { ImportStatus, type ImportOutcome } from "./-components/ImportStatus.js";
import { ImportEntry } from "./-components/ImportEntry.js";
import { ImportReview } from "./-components/ImportReview.js";

export const Route = createFileRoute("/migrate_/tricount")({
  parent: parentAt("/"),
  presentation: "modal",
  component: RouteComponent,
});

type MigrationState =
  | { type: "idle" | "checking" | "unavailable" }
  | { type: "review"; data: MigrationData }
  | { type: "failed"; data: MigrationData; message: string }
  | ImportOutcome;

function RouteComponent() {
  const [state, setState] = useState<MigrationState>({ type: "idle" });
  const [link, setLink] = useState<string>();
  const [attachments, setAttachments] = useState(true);
  const [participantId, setParticipantId] = useState<string | null>(null);
  const { repo, partyListHandle } = usePartyListDocument();
  const navigation = use(ModalSheetNavigationContext);
  const busy = state.type === "checking" || state.type === "importing";

  useEffect(() => {
    if (state.type === "importing") return navigation?.register(() => false);
  }, [state.type, navigation]);

  async function checkLink() {
    const key = extractTricountId(link ?? "");

    if (!key || busy) return;
    trackEvent("tricount_import_started");
    setState({ type: "checking" });

    try {
      const data = await trizumApiClient.migration.importTricount(key);
      setState({ type: "review", data });
    } catch {
      trackEvent("tricount_import_failed");
      setState({ type: "unavailable" });
    }
  }

  async function migrate(data: MigrationData) {
    if (state.type === "failed") trackEvent("tricount_import_started");
    setState({ type: "importing", data, name: t`Creating your party…`, progress: 0 });
    let failed = false;

    try {
      const partyId = await createPartyFromMigrationData({
        repo,
        data,
        importAttachments: attachments,
        partyListHandle,
        onProgress: (progress) => {
          // Other attachment downloads may still finish after a failed request.
          if (!failed) setState({ type: "importing", data, ...progress });
        },
      });

      trackEvent("tricount_import_completed");
      setState({ type: "success", partyId, data });
    } catch (error) {
      failed = true;
      trackEvent("tricount_import_failed");
      setState({
        type: "failed",
        data,
        message:
          error instanceof AttachmentImportError
            ? t`An attachment couldn’t be downloaded. Try again or turn off attachments to import just the expenses.`
            : t`Import failed. Check your connection and try again.`,
      });
    }
  }

  if (state.type === "importing" || state.type === "success") {
    return (
      <div className="h-full overflow-y-auto overscroll-contain bg-neutral-100 dark:bg-black">
        <ImportStatus state={state} participantId={participantId} onSelect={setParticipantId} />
      </div>
    );
  }

  const review = state.type === "review" || state.type === "failed";

  function editLink() {
    setParticipantId(null);
    setState({ type: "idle" });
  }

  return (
    <PartyEntrySheet
      title={review ? t`Review import` : t`Import from Tricount`}
      busy={state.type === "checking"}
      onBack={review ? editLink : undefined}
    >
      {review ? (
        <ImportReview
          data={state.data}
          error={state.type === "failed" ? state.message : undefined}
          attachments={attachments}
          onAttachmentsChange={setAttachments}
          onImport={() => void migrate(state.data)}
        />
      ) : (
        <ImportEntry
          link={link}
          checking={state.type === "checking"}
          unavailable={state.type === "unavailable"}
          onChange={(value) => {
            setLink(value);
            setParticipantId(null);
            setState({ type: "idle" });
          }}
          onSubmit={() => void checkLink()}
        />
      )}
    </PartyEntrySheet>
  );
}
