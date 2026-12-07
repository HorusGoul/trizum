import { z } from "zod";
import { hasLocalPartyListData } from "#src/lib/cloudSyncRouteState.ts";
import type { PartyList } from "#src/models/partyList.ts";

export const ONBOARDING_VARIANTS = ["story", "wizard", "sandbox"] as const;

export type OnboardingVariant = (typeof ONBOARDING_VARIANTS)[number];

export const DEFAULT_ONBOARDING_VARIANT: OnboardingVariant = "story";

const ONBOARDING_COMPLETED_STORAGE_KEY = "trizum:onboardingCompleted";

const onboardingVariantSchema = z.enum(ONBOARDING_VARIANTS).catch(DEFAULT_ONBOARDING_VARIANT);

/** Reads a variant from untrusted input, such as a search param, defaulting to "story". */
export const parseOnboardingVariant = onboardingVariantSchema.parse.bind(onboardingVariantSchema);

function getStorage(): Storage | undefined {
  try {
    return "localStorage" in globalThis ? globalThis.localStorage : undefined;
  } catch {
    // Access can throw when storage is disabled, as in some private modes.
    return undefined;
  }
}

/** Whether this device finished or skipped onboarding. Restricted storage reads as not completed. */
export function hasCompletedOnboarding(): boolean {
  try {
    return getStorage()?.getItem(ONBOARDING_COMPLETED_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function markOnboardingCompleted(): void {
  try {
    getStorage()?.setItem(ONBOARDING_COMPLETED_STORAGE_KEY, "true");
  } catch {
    // Without storage, onboarding may show again next launch; that is harmless.
  }
}

export function resetOnboardingCompleted(): void {
  try {
    getStorage()?.removeItem(ONBOARDING_COMPLETED_STORAGE_KEY);
  } catch {
    // Nothing was stored.
  }
}

/**
 * Whether a profile has been used before, even with no party in it now: a user who left
 * their last party, or who set up their profile before onboarding recorded completion, is
 * not a first launch. A brand-new profile has none of these.
 */
export function isEstablishedPartyList(partyList: PartyList): boolean {
  return (
    hasLocalPartyListData(partyList) ||
    // Saved settings write these explicitly, even when the user cleared them.
    partyList.paymentMethods !== undefined ||
    partyList.openLastPartyOnLaunch !== undefined ||
    partyList.autoOpenCalculator !== undefined ||
    partyList.usageAnalyticsEnabled !== undefined ||
    partyList.premiumBannerDismissed !== undefined ||
    // Set to `null` when the last opened party is left, so it marks a profile that had one.
    partyList.lastOpenedPartyId !== undefined
  );
}

/** Whether `/` should send this device to first-launch onboarding. */
export function shouldStartOnboarding(partyList: PartyList | undefined): boolean {
  if (hasCompletedOnboarding()) return false;

  return !partyList || !isEstablishedPartyList(partyList);
}
