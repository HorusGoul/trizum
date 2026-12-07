import { useLingui } from "@lingui/react";
import type { DocumentId } from "@automerge/automerge-repo/slim";
import type { Transition } from "motion/react";
import { useState } from "react";
import type { UseRouteQRScannerReturn } from "#src/components/useRouteQRScanner.ts";
import type { CreatedPartyResult } from "#src/lib/createParty.ts";

/** The step every variant ends on, showing the party from `partyId`. */
export const SIGN_IN_STEP = "signin";

/** The join step, shared by every variant, which the QR scanner opens over. */
export const JOIN_STEP = "join";

/**
 * What the `/onboarding` route gives each onboarding variant. The active step lives in the
 * route's search params, so Back steps through onboarding and a reload stays on the step.
 */
export interface OnboardingPrototypeProps {
  scanner: UseRouteQRScannerReturn;
  /** The step from the URL, unchecked. Each variant falls back to its first step. */
  step: string | undefined;
  /** The party the sign-in step shows: the one just created or joined. */
  partyId: DocumentId | undefined;
  /** Moves forward to `step` with a new history entry, so Back returns to this one. */
  onStepChange: (step: string, options?: { replace?: boolean }) => void;
  /** Goes back one step: through history when it is there, or else straight to `fallbackStep`. */
  onStepBack: (fallbackStep: string) => void;
  /**
   * The user created a party. The route shows the sign-in step for it in place of the
   * creation step, and onboarding is done even if they leave before the last step.
   */
  onPartyCreated: (result: CreatedPartyResult) => void;
  onFinishToParty: (partyId: DocumentId) => void;
  /** The user switched this device to their cloud data, which may not hold `partyId`. */
  onCloudDataActivated: (partyId: DocumentId) => void;
  onJoinPartyId: (partyId: DocumentId) => void;
  onSkipToHome: () => void;
  onSignInExistingAccount: () => void;
  /** Where web sign-in comes back to after the party exists. */
  buildSignInReturnTo: (partyId: DocumentId) => string;
}

/** Forward steps enter from the trailing edge, Back from the leading edge. */
export type StepDirection = 1 | -1;

/** Reads a step from the URL, falling back to the variant's first step for anything else. */
export function parseStep<Step extends string>(
  step: string | undefined,
  steps: readonly Step[],
): Step {
  return steps.find((candidate) => candidate === step) ?? steps[0]!;
}

/**
 * The direction of travel between steps, from their position in the flow: a later step
 * enters as forward, an earlier one as Back, however the step changed (button, Back, URL).
 */
export function useStepDirection(position: number): StepDirection {
  const [state, setState] = useState<{ position: number; direction: StepDirection }>({
    position,
    direction: 1,
  });

  if (state.position !== position) {
    const direction: StepDirection = position > state.position ? 1 : -1;

    setState({ position, direction });

    return direction;
  }

  return state.direction;
}

/** Critically damped: step changes settle without overshoot. */
export const stepSpring: Transition = { type: "spring", duration: 0.38, bounce: 0 };

/** A little life for toggles the user flips on purpose. */
export const toggleSpring: Transition = { type: "spring", duration: 0.32, bounce: 0.15 };

/** Formats demo amounts in the user's locale, so the examples read like their own money. */
export function useDemoMoney() {
  const { i18n } = useLingui();

  return (amount: number, currency = "EUR") =>
    new Intl.NumberFormat(i18n.locale, {
      style: "currency",
      currency,
      maximumFractionDigits: currency === "JPY" ? 0 : 2,
    }).format(amount);
}

/** Names in the demo cards. They are people, so they are not translated. */
export const DEMO_PEOPLE = ["Alex", "Sam", "Maya"] as const;

export type DemoSyncStatus = "offline" | "syncing" | "synced";
