import { t } from "@lingui/core/macro";
import { isValidDocumentId, type DocumentId } from "@automerge/automerge-repo/slim";
import { Button } from "@trizum/ui/Button";
import { cn } from "@trizum/ui/utils";
import { createFileRoute, useLocation, useNavigate, useRouter } from "@trizum/router";
import { LazyMotion, domMax } from "motion/react";
import { useEffect } from "react";
import { ConversationalWizardOnboarding } from "#src/components/onboarding/prototypes/ConversationalWizardOnboarding.tsx";
import { GuidedStoryOnboarding } from "#src/components/onboarding/prototypes/GuidedStoryOnboarding.tsx";
import { InteractiveSandboxOnboarding } from "#src/components/onboarding/prototypes/InteractiveSandboxOnboarding.tsx";
import {
  JOIN_STEP,
  SIGN_IN_STEP,
  type OnboardingPrototypeProps,
} from "#src/components/onboarding/prototypes/onboardingShared.ts";
import { useRouteQRScanner } from "#src/components/useRouteQRScanner.ts";
import { usePartyList } from "#src/hooks/usePartyList.ts";
import { useAppSession } from "#src/lib/auth-client.ts";
import { documentCache } from "#src/lib/automerge/suspense-hooks.ts";
import { useRepo } from "#src/lib/automerge/useRepo.ts";
import { closeRouteState } from "#src/lib/navigationHistory.ts";
import {
  DEFAULT_ONBOARDING_VARIANT,
  ONBOARDING_VARIANTS,
  markOnboardingCompleted,
  parseOnboardingVariant,
  type OnboardingVariant,
} from "#src/lib/onboardingState.ts";
import { parentAt } from "#src/lib/routeParents.ts";
import { optionalSearchTextSchema, type AppSearch } from "#src/lib/routerSearch.ts";
import { getActivePartyListId, type PartyList } from "#src/models/partyList.ts";

interface OnboardingSearch {
  variant?: OnboardingVariant;
  scanning?: boolean;
  /** Hides the variant switcher, as on a real first launch. */
  clean?: boolean;
  /** The onboarding step on screen, so Back and reloads keep the user's place. */
  step?: string;
  /** The party the sign-in step shows. */
  partyId?: DocumentId;
}

function isSearchTrue(value: AppSearch[string]) {
  return value === true || value === "true";
}

export const Route = createFileRoute("/onboarding")({
  parent: parentAt("/"),
  validateSearch: (search: AppSearch): OnboardingSearch => {
    const partyId = optionalSearchTextSchema.parse(search.partyId);

    return {
      variant: search.variant === undefined ? undefined : parseOnboardingVariant(search.variant),
      scanning: isSearchTrue(search.scanning) || undefined,
      clean: isSearchTrue(search.clean) || undefined,
      step: optionalSearchTextSchema.parse(search.step),
      partyId: partyId && isValidDocumentId(partyId) ? partyId : undefined,
    };
  },
  component: Onboarding,
});

function getVariantLabel(variant: OnboardingVariant) {
  switch (variant) {
    case "story":
      return t`Story`;
    case "wizard":
      return t`Wizard`;
    case "sandbox":
      return t`Sandbox`;
  }
}

function Onboarding() {
  const router = useRouter();
  const repo = useRepo();
  const session = useAppSession();
  const { partyList } = usePartyList();
  const currentLocation = useLocation();
  const navigate = useNavigate({ from: Route.fullPath });
  const search = Route.useSearch();
  const variant = search.variant ?? DEFAULT_ONBOARDING_VARIANT;
  // The scanner opens over the join step, so a reload while scanning stays there.
  const step = search.step ?? (search.scanning ? JOIN_STEP : undefined);

  const scanner = useRouteQRScanner({
    scanning: search.scanning,
    currentLocation,
    buildLocation: (options) => router.buildLocation({ ...options, from: Route.fullPath }),
    navigate: ({ search: nextSearch, replace }) => {
      void navigate({ search: (prev) => ({ ...prev, ...nextSearch }), replace });
    },
    history: router.history,
  });

  function showStep(nextStep: string, { replace = false, partyId = search.partyId } = {}) {
    void navigate({
      search: (prev) => ({ ...prev, step: nextStep, partyId, scanning: undefined }),
      replace,
    });
  }

  function openParty(partyId: DocumentId) {
    markOnboardingCompleted();
    void navigate({
      to: "/party/$partyId",
      params: { partyId },
      search: { tab: "expenses" },
      replace: true,
    });
  }

  /** The sign-in step for `partyId`, as a URL to come back to after choosing who you are. */
  function getSignInStepHref(partyId: DocumentId) {
    return router.buildLocation({
      to: "/onboarding",
      search: { variant, step: SIGN_IN_STEP, partyId, clean: search.clean },
    }).href;
  }

  function joinParty(partyId: DocumentId) {
    const isMember =
      partyList.parties[partyId] === true &&
      partyList.participantInParties?.[partyId] !== undefined;

    // Signed in, the party syncs already: there is no sign-in step left to show.
    if (session.data?.user) {
      // Someone who still has to join is sent to choose who they are, which then
      // completes onboarding.
      if (isMember) markOnboardingCompleted();
      void navigate({
        to: "/party/$partyId",
        params: { partyId },
        search: { tab: "expenses" },
        replace: true,
      });

      return;
    }

    if (isMember) {
      showStep(SIGN_IN_STEP, { partyId });

      return;
    }

    // Choosing who you are joins the party and comes back to the sign-in step for it. The
    // join step is replaced, so that return opens onboarding afresh at the sign-in step;
    // Back from choosing leads to the step before joining.
    void navigate({
      to: "/party/$partyId/who",
      params: { partyId },
      search: { redirectTo: getSignInStepHref(partyId) },
      replace: true,
    });
  }

  async function finishAfterCloudSwitch(partyId: DocumentId) {
    markOnboardingCompleted();

    // The device now uses the account's cloud profile, which may not have this party.
    const activePartyListId = getActivePartyListId(repo);

    // SAFETY: The active party-list ID names a PartyList document; the shared cache erases document types.
    const activePartyList = (await documentCache.readAsync(repo, activePartyListId)) as
      | PartyList
      | undefined;

    const hasParty =
      activePartyList?.parties[partyId] === true &&
      activePartyList.participantInParties?.[partyId] !== undefined;

    if (hasParty) {
      openParty(partyId);

      return;
    }

    void navigate({ to: "/", replace: true });
  }

  const isSignedIn = Boolean(session.data?.user);
  const signInPartyId = step === SIGN_IN_STEP ? search.partyId : undefined;

  const isMissingSignedInParty =
    isSignedIn &&
    signInPartyId !== undefined &&
    (partyList.parties[signInPartyId] !== true ||
      partyList.participantInParties?.[signInPartyId] === undefined);

  // Returning from web magic-link or social sign-in after switching to an existing cloud profile
  // that does not contain the just-created local party sends the user home instead of `/who`.
  useEffect(() => {
    if (!isMissingSignedInParty) return;

    markOnboardingCompleted();
    void navigate({ to: "/", replace: true });
  }, [isMissingSignedInParty, navigate]);

  const prototypeProps: OnboardingPrototypeProps = {
    scanner,
    step,
    partyId: search.partyId,
    onStepChange: (nextStep, options) => showStep(nextStep, options),
    onStepBack: (fallbackStep) => {
      closeRouteState(currentLocation, router.history, () =>
        showStep(fallbackStep, { replace: true }),
      );
    },
    onPartyCreated: (result) => {
      // Marked as soon as the party exists, so returning from a web sign-in redirect lands in
      // the party and never in onboarding again.
      markOnboardingCompleted();
      // In place of the creation step, so Back never offers to create it again.
      showStep(SIGN_IN_STEP, { replace: true, partyId: result.partyId });
    },
    onFinishToParty: openParty,
    onCloudDataActivated: (partyId) => {
      void finishAfterCloudSwitch(partyId);
    },
    onJoinPartyId: joinParty,
    onSkipToHome: () => {
      markOnboardingCompleted();
      void navigate({ to: "/", replace: true });
    },
    // Onboarding completes once signing in brings the account's data to this device; until
    // then a later launch offers onboarding again. Replaced, so Back from home skips it.
    onSignInExistingAccount: () => {
      void navigate({ to: "/settings/cloud-sync", search: { returnTo: "/" }, replace: true });
    },
    // Return to this sign-in step so switching to an existing cloud profile checks membership
    // against the active profile instead of opening an unjoined local party on `/who`.
    buildSignInReturnTo: (partyId) => getSignInStepHref(partyId),
  };

  if (isMissingSignedInParty) return null;

  return (
    <LazyMotion features={domMax}>
      <div className="pt-safe flex min-h-full flex-col overflow-x-clip">
        {search.clean ? null : (
          <VariantSwitcher
            value={variant}
            onChange={(next) => {
              void navigate({
                // Only the steps every variant has carry over.
                search: (prev) => ({
                  ...prev,
                  variant: next,
                  step:
                    prev.step === SIGN_IN_STEP || prev.step === JOIN_STEP ? prev.step : undefined,
                }),
                replace: true,
              });
            }}
          />
        )}

        {variant === "wizard" ? (
          <ConversationalWizardOnboarding key={variant} {...prototypeProps} />
        ) : variant === "sandbox" ? (
          <InteractiveSandboxOnboarding key={variant} {...prototypeProps} />
        ) : (
          <GuidedStoryOnboarding key={variant} {...prototypeProps} />
        )}
      </div>
    </LazyMotion>
  );
}

/** Switches between onboarding prototypes while they are being compared. */
function VariantSwitcher({
  value,
  onChange,
}: {
  value: OnboardingVariant;
  onChange: (variant: OnboardingVariant) => void;
}) {
  return (
    <div className="container flex justify-center px-4 pt-2">
      <fieldset
        aria-label={t`Onboarding prototype`}
        className="flex rounded-full bg-neutral-950/5 p-0.5 dark:bg-white/10"
      >
        {ONBOARDING_VARIANTS.map((variant) => {
          const isSelected = variant === value;

          return (
            <Button
              key={variant}
              color={isSelected ? "neutral-strong" : "transparent"}
              size="sm"
              aria-pressed={isSelected}
              className={cn(
                "w-auto px-3 text-xs font-semibold",
                !isSelected && "text-neutral-600 dark:text-neutral-400",
              )}
              onPress={() => onChange(variant)}
            >
              {getVariantLabel(variant)}
            </Button>
          );
        })}
      </fieldset>
    </div>
  );
}
