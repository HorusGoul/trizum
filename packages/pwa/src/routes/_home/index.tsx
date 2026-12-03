import type { PartyList } from "#src/models/partyList.js";
import { documentCache } from "#src/lib/automerge/suspense-hooks.js";
import { isValidDocumentId } from "@automerge/automerge-repo/slim";
import { createFileRoute, redirect } from "@trizum/router";

// The shortcut is for a launch on the home screen. Launched anywhere else, the home screen
// is only what Back leads to, and must not send the user away again.
let hasRedirectedThisSession = window.location.pathname !== "/";

export const Route = createFileRoute("/_home/")({
  beforeLoad: async ({ context, search }) => {
    // Only redirect once per session (on app launch)
    if (hasRedirectedThisSession) {
      return;
    }

    // An explicit Premium return takes priority over the launch shortcut.
    if (search.premium) {
      hasRedirectedThisSession = true;

      return;
    }

    const partyListId = localStorage.getItem("partyListId");

    if (!partyListId || !isValidDocumentId(partyListId)) {
      return;
    }

    // SAFETY: getPartyListId selects the local PartyList document; the shared cache erases its document type.
    const partyList = (await documentCache.readAsync(context.repo, partyListId)) as
      | PartyList
      | undefined;

    if (!partyList) {
      return;
    }

    const { openLastPartyOnLaunch, lastOpenedPartyId, parties } = partyList;

    if (
      openLastPartyOnLaunch &&
      lastOpenedPartyId &&
      isValidDocumentId(lastOpenedPartyId) &&
      parties[lastOpenedPartyId] &&
      partyList.archivedParties?.[lastOpenedPartyId] !== true
    ) {
      hasRedirectedThisSession = true;
      throw redirect({
        to: "/party/$partyId",
        params: { partyId: lastOpenedPartyId },
        search: { tab: "expenses" },
        replace: true,
      });
    }
  },
});
