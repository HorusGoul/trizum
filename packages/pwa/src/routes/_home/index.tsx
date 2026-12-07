import type { PartyList } from "#src/models/partyList.js";
import { documentCache } from "#src/lib/automerge/suspense-hooks.js";
import { isValidDocumentId } from "@automerge/automerge-repo/slim";
import { createFileRoute, redirect } from "@trizum/router";
import {
  DEFAULT_ONBOARDING_VARIANT,
  hasCompletedOnboarding,
  shouldStartOnboarding,
} from "#src/lib/onboardingState.ts";

function redirectToOnboarding() {
  return redirect({
    to: "/onboarding",
    search: { variant: DEFAULT_ONBOARDING_VARIANT, clean: true },
    replace: true,
  });
}

// The shortcut is for a launch on the home screen. Launched anywhere else, the home screen
// is only what Back leads to, and must not send the user away again.
let hasDecidedLaunchScreen = window.location.pathname !== "/";

export const Route = createFileRoute("/_home/")({
  beforeLoad: async ({ context, search }) => {
    if (hasDecidedLaunchScreen) {
      return;
    }

    // Decided once, on the first load of the home screen, whatever the decision is. The home
    // screen loads again each time it is mounted under another screen or returned to.
    hasDecidedLaunchScreen = true;

    // An explicit Premium return takes priority over the launch shortcut.
    if (search.premium) return;

    const partyListId = localStorage.getItem("partyListId");

    if (!partyListId || !isValidDocumentId(partyListId)) {
      // A device that has never opened a party list is a first launch.
      if (!hasCompletedOnboarding()) throw redirectToOnboarding();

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

    // A profile that was used before is not a first launch, even with no party in it now.
    if (shouldStartOnboarding(partyList)) throw redirectToOnboarding();

    if (
      openLastPartyOnLaunch &&
      lastOpenedPartyId &&
      isValidDocumentId(lastOpenedPartyId) &&
      parties[lastOpenedPartyId] &&
      partyList.archivedParties?.[lastOpenedPartyId] !== true
    ) {
      throw redirect({
        to: "/party/$partyId",
        params: { partyId: lastOpenedPartyId },
        search: { tab: "expenses" },
        replace: true,
      });
    }
  },
});
