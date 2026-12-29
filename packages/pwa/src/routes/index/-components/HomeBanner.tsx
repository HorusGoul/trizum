import { trackEvent } from "#src/lib/analytics.ts";
import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { useEffect, useEffectEvent } from "react";
import { useLocation, useNavigate, useSearch } from "@trizum/router";
import { usePartyList } from "#src/hooks/usePartyList.ts";
import { usePremiumDialogs } from "#src/hooks/usePremiumDialogs.ts";
import { useAppSession } from "#src/lib/auth-client.ts";
import { useAdProtectedFlow } from "#src/lib/advertising/AdvertisingContext.ts";
import { usePremium } from "#src/lib/premium/PremiumContext.ts";
import { getRevenueCatPlatform } from "#src/lib/premium/revenueCatConfig.ts";
import { Icon } from "@trizum/ui/Icon";
import { IconButton } from "@trizum/ui/IconButton";
import { RowButton } from "@trizum/ui/RowButton";
import { ProfileSetupCard } from "./ProfileSetupCard.tsx";

export function HomeBanner({ isVisible }: { isVisible: boolean }) {
  const { partyList, dismissPremiumBanner } = usePartyList();
  const navigate = useNavigate();
  const isHome = useLocation({ select: (location) => location.pathname === "/" });
  const resumePremium = useSearch({ strict: false, select: (search) => search.premium });
  const session = useAppSession();
  const premium = usePremium();
  const isNative = Boolean(getRevenueCatPlatform());

  const dialogs = usePremiumDialogs({
    userId: session.data?.user.id ?? null,
    isNative,
    presentPaywall: premium.presentPaywall,
  });

  useAdProtectedFlow(dialogs.dialog.kind !== "closed");

  const resumeAfterSignIn = useEffectEvent(() => {
    // Consume the return intent so navigation and later sign-ins cannot replay it.
    void navigate({ to: "/", search: { premium: undefined }, replace: true });

    if (isNative && session.data?.user) dialogs.openPremium();
  });

  useEffect(() => {
    if (isHome && resumePremium && !session.isPending) resumeAfterSignIn();
  }, [isHome, resumePremium, session.isPending]);

  function openPremium() {
    if (session.data?.user) {
      dialogs.openPremium();
    } else {
      // The route owns sign-in, including magic-link callbacks and cloud-profile choice.
      void navigate({ to: "/settings/cloud-sync", search: { returnTo: "/?premium=true" } });
    }
  }

  const needsProfileSetup = !partyList.username?.trim();
  const showPremium = isNative && premium.status === "free" && !partyList.premiumBannerDismissed;

  return (
    <>
      {isVisible && (needsProfileSetup || showPremium) ? (
        <div className="px-safe-or-3.5 container mb-4">
          {needsProfileSetup ? (
            <ProfileSetupCard />
          ) : (
            <div className="surface flex items-start rounded-3xl">
              <RowButton
                onPress={openPremium}
                isDisabled={dialogs.dialog.kind !== "closed"}
                className="flex w-auto min-w-0 flex-1 items-start gap-4 rounded-3xl p-4 text-neutral-950 dark:text-neutral-50"
              >
                <div className="-mt-0.5 flex h-8 w-8 shrink-0 justify-center">
                  <Icon icon="lucide.sparkles" className="text-accent-600 dark:text-accent-400" />
                </div>
                <span className="flex flex-1 flex-col gap-0.5">
                  <span className="text-lg leading-tight font-semibold">
                    <Trans>Enjoy trizum ad-free</Trans>
                  </span>
                  <span className="text-sm text-neutral-600 dark:text-neutral-400">
                    <Trans>Explore Premium</Trans>
                  </span>
                </span>
              </RowButton>
              <IconButton
                icon="lucide.x"
                aria-label={t`Dismiss Premium banner`}
                onPress={() => {
                  dismissPremiumBanner();
                  trackEvent("premium_banner_dismissed");
                }}
                isDisabled={dialogs.dialog.kind !== "closed"}
                className="mt-2 mr-2 shrink-0 text-neutral-500 dark:text-neutral-400"
                iconClassName="size-5"
              />
            </div>
          )}
        </div>
      ) : null}
    </>
  );
}
