import { Capacitor } from "@capacitor/core";
import { Trans, useLingui } from "@lingui/react/macro";
import { useNavigate } from "@trizum/router";
import { toast } from "sonner";
import { useAdvertising } from "#src/lib/advertising/AdvertisingContext.ts";
import { useAppSession } from "#src/lib/auth-client.ts";
import { getAuthSessionStatus, type AuthSessionStatus } from "#src/lib/authSessionStatus.ts";
import { usePremium } from "#src/lib/premium/PremiumContext.ts";
import { ProfileRow } from "./ProfileLayout.tsx";

export function PremiumRow({ onBrowserHelp }: { onBrowserHelp: () => void }) {
  const { t } = useLingui();
  const session = useAppSession();
  const navigate = useNavigate();
  const { isPremium, presentCustomerCenter, presentPaywall, status } = usePremium();
  const { registerProtectedFlow } = useAdvertising();

  if (!Capacitor.isNativePlatform()) {
    return <ProfileRow icon="lucide.sparkles" title={t`Premium`} onPress={onBrowserHelp} />;
  }

  const sessionStatus = getAuthSessionStatus(session);
  const isSignedIn = sessionStatus === "signed-in";
  const isLoading = sessionStatus === "pending" || status === "loading";

  async function openPremium() {
    if (sessionStatus === "unavailable") {
      await session.refetch();

      return;
    }

    if (sessionStatus === "pending") {
      return;
    }

    if (!isSignedIn) {
      await navigate({ to: "/settings/cloud-sync", search: { returnTo: "/settings" } });

      return;
    }

    const unregisterProtectedFlow = registerProtectedFlow();

    try {
      if (isPremium) {
        await presentCustomerCenter();
      } else {
        await presentPaywall();
      }
    } catch {
      toast.error(t`Could not open Premium. Please try again.`);
    }

    unregisterProtectedFlow();
  }

  return (
    <ProfileRow
      icon="lucide.sparkles"
      title={t`Premium`}
      description={
        <PremiumStatusDescription
          isLoading={isLoading}
          isPremium={isPremium}
          sessionStatus={sessionStatus}
          status={status}
        />
      }
      isDisabled={isLoading}
      onPress={() => void openPremium()}
    />
  );
}

function PremiumStatusDescription({
  isLoading,
  isPremium,
  sessionStatus,
  status,
}: {
  isLoading: boolean;
  isPremium: boolean;
  sessionStatus: AuthSessionStatus;
  status: ReturnType<typeof usePremium>["status"];
}) {
  if (isLoading) {
    return <Trans>Checking Premium status…</Trans>;
  }

  if (sessionStatus === "unavailable") {
    return <Trans>Your account could not be checked. Connect to the internet and try again.</Trans>;
  }

  if (sessionStatus === "signed-out") {
    return <Trans>Sign in to purchase or restore Premium across your devices.</Trans>;
  }

  if (isPremium) {
    return <Trans>Premium is active on this account.</Trans>;
  }

  if (status === "error") {
    return <Trans>Premium status could not be checked. Try again.</Trans>;
  }

  return <Trans>Choose monthly, annual, or lifetime access.</Trans>;
}
