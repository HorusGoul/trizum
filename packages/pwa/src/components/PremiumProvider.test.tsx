// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vite-plus/test";
import type { ComponentProps } from "react";
import { usePremium, type PremiumContextValue } from "#src/lib/premium/PremiumContext.ts";
import type { PremiumPaywall } from "./PremiumPaywall.tsx";
import { PremiumProviderState } from "./PremiumProvider.tsx";
import { UpdateContext } from "./UpdateContext.tsx";

const paywall = vi.hoisted<{ props: ComponentProps<typeof PremiumPaywall> | null }>(() => ({
  props: null,
}));

function Paywall(props: ComponentProps<typeof PremiumPaywall>) {
  paywall.props = props;

  return null;
}

const capturePremium = vi.fn<(value: PremiumContextValue) => void>();

function CapturePremium() {
  capturePremium(usePremium());

  return null;
}

beforeEach(() => {
  capturePremium.mockClear();
  renderToStaticMarkup(
    <PremiumProviderState
      userId="test-user"
      hasSessionError={false}
      isSessionPending={false}
      platform={undefined}
      Paywall={Paywall}
    >
      <CapturePremium />
    </PremiumProviderState>,
  );
});

it("returns no new entitlement when the paywall is dismissed", async () => {
  const premium = capturePremium.mock.lastCall![0];
  const result = premium.presentPaywall();
  paywall.props!.onOpenChange(false);
  await expect(result).resolves.toBeNull();
});

it("returns the purchase or restore result and clears it when reopening", async () => {
  const premium = capturePremium.mock.lastCall![0];
  const result = premium.presentPaywall();
  const entitlement = { isPremium: true, hasActiveSubscription: true };
  paywall.props!.onEntitlementChange(entitlement);
  paywall.props!.onOpenChange(false);
  await expect(result).resolves.toEqual(entitlement);
  const reopened = premium.presentPaywall();
  paywall.props!.onOpenChange(false);
  await expect(reopened).resolves.toBeNull();
});

it.each([
  [false, true],
  [true, false],
])(
  "with a forced update required %s, keeps a requested paywall open: %s",
  async (isUpdateRequired, isOpen) => {
    // SAFETY: React reads this optional test-only flag from the global object; production globals do not declare it.
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const root = createRoot(document.createElement("div"));

    await act(async () =>
      root.render(
        <UpdateContext
          value={{
            isUpdateAvailable: true,
            updateAction: "install",
            isUpdateRequired,
            isUpdating: false,
            update: async () => ({ status: "started" }),
            checkForUpdate: async () => "failed",
          }}
        >
          <PremiumProviderState
            userId="test-user"
            hasSessionError={false}
            isSessionPending={false}
            platform={undefined}
            Paywall={Paywall}
          >
            <CapturePremium />
          </PremiumProviderState>
        </UpdateContext>,
      ),
    );

    await act(async () => void capturePremium.mock.lastCall![0].presentPaywall());

    expect(paywall.props?.isOpen).toBe(isOpen);
    await act(async () => root.unmount());
  },
);
