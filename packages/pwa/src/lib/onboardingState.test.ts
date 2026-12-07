// @vitest-environment jsdom

import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import {
  DEFAULT_ONBOARDING_VARIANT,
  hasCompletedOnboarding,
  isEstablishedPartyList,
  markOnboardingCompleted,
  parseOnboardingVariant,
  resetOnboardingCompleted,
  shouldStartOnboarding,
} from "./onboardingState.ts";
import type { DocumentId } from "@automerge/automerge-repo/slim";
import type { PartyList } from "#src/models/partyList.ts";

// SAFETY: Tests use syntactically opaque IDs; no document is read.
const partyId = "party-document" as DocumentId;

/** A profile exactly as a first launch creates it. */
function freshPartyList(overrides: Partial<PartyList> = {}): PartyList {
  return {
    // SAFETY: See partyId.
    id: "party-list-document" as DocumentId,
    type: "partyList",
    username: "",
    phone: "",
    parties: {},
    pinnedParties: {},
    archivedParties: {},
    lastUsedAt: {},
    participantInParties: {},
    ...overrides,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("parseOnboardingVariant", () => {
  test.each(["story", "wizard", "sandbox"])("accepts %s", (variant) => {
    expect(parseOnboardingVariant(variant)).toBe(variant);
  });

  test.each([undefined, null, "", "other", 1, ["story"]])("defaults %s", (value) => {
    expect(parseOnboardingVariant(value)).toBe(DEFAULT_ONBOARDING_VARIANT);
  });
});

describe("onboarding completion", () => {
  test("marks and resets completion", () => {
    expect(hasCompletedOnboarding()).toBe(false);
    markOnboardingCompleted();
    expect(hasCompletedOnboarding()).toBe(true);
    resetOnboardingCompleted();
    expect(hasCompletedOnboarding()).toBe(false);
  });

  test("tolerates storage that throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });

    expect(() => markOnboardingCompleted()).not.toThrow();
    expect(hasCompletedOnboarding()).toBe(false);
  });
});

describe("first-launch onboarding", () => {
  test("starts for a device without a profile or with a fresh one", () => {
    expect(shouldStartOnboarding(undefined)).toBe(true);
    expect(isEstablishedPartyList(freshPartyList())).toBe(false);
    expect(shouldStartOnboarding(freshPartyList())).toBe(true);
  });

  test.each<[string, Partial<PartyList>]>([
    ["a party", { parties: { [partyId]: true } }],
    ["an archived party", { archivedParties: { [partyId]: true } }],
    ["a name", { username: "Ana" }],
    ["a phone", { phone: "+34600000000" }],
    ["payment methods", { paymentMethods: { paypal: "ana@example.com" } }],
    ["payment methods saved empty", { paymentMethods: {} }],
    // SAFETY: See partyId.
    ["an avatar", { avatarId: "avatar-document" as DocumentId }],
    ["a locale", { locale: "es" }],
    ["a hue", { hue: 200 }],
    ["launch preference saved off", { openLastPartyOnLaunch: false }],
    ["usage analytics saved off", { usageAnalyticsEnabled: false }],
    ["a left last party", { lastOpenedPartyId: null }],
    ["a dismissed banner", { premiumBannerDismissed: true }],
  ])("skips for an empty profile that has %s", (_case, overrides) => {
    const partyList = freshPartyList(overrides);

    expect(isEstablishedPartyList(partyList)).toBe(true);
    expect(shouldStartOnboarding(partyList)).toBe(false);
  });

  test("skips once onboarding was completed", () => {
    markOnboardingCompleted();

    expect(shouldStartOnboarding(undefined)).toBe(false);
    expect(shouldStartOnboarding(freshPartyList())).toBe(false);
  });
});
