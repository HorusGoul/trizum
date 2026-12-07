import type { DocumentId } from "@automerge/automerge-repo/slim";
import { useSuspenseDocument } from "#src/lib/automerge/suspense-hooks.ts";
import { DEFAULT_PARTY_SYMBOL, type Party } from "#src/models/party.ts";
import { OnboardingSignInStep, type OnboardingSignInStepProps } from "./OnboardingSignInStep.tsx";

/**
 * The sign-in step for a party in this device's storage, read from its document so the
 * summary is the same after a reload or a return from choosing who you are.
 */
export function OnboardingPartySignIn({
  partyId,
  ...props
}: Omit<OnboardingSignInStepProps, "partySummary"> & { partyId: DocumentId }) {
  const [party] = useSuspenseDocument<Party>(partyId);

  const partySummary = party
    ? {
        name: party.name,
        symbol: party.symbol ?? DEFAULT_PARTY_SYMBOL,
        participantCount: Object.values(party.participants).filter(
          (participant) => !participant.isArchived,
        ).length,
      }
    : undefined;

  return <OnboardingSignInStep partySummary={partySummary} {...props} />;
}
