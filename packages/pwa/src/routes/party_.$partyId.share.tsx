import { partyParent } from "#src/lib/routeParents.ts";
import { trackEvent } from "#src/lib/analytics.ts";
import { Trans } from "@lingui/react/macro";
import { useLingui } from "@lingui/react";
import { t } from "@lingui/core/macro";
import { BackButton } from "#src/components/BackButton.tsx";
import { useCurrentParty } from "#src/hooks/useParty.ts";
import { Button } from "@trizum/ui/Button";
import { Icon } from "@trizum/ui/Icon";
import { QRCode } from "@trizum/ui/QRCode";
import { createFileRoute } from "@trizum/router";
import { PartyPendingComponent } from "#src/components/PartyPendingComponent.tsx";
import { useId } from "react";
import { toast } from "sonner";
import { Share } from "@capacitor/share";
import { getAppLink } from "#src/lib/link.ts";
import { getSupportedLocale, type SupportedLocale } from "#src/lib/locales.js";

export const Route = createFileRoute("/party_/$partyId/share")({
  parent: partyParent,
  component: RouteComponent,
  pendingComponent: PartyPendingComponent,
  loader: async () => {
    return {
      canShare: await Share.canShare().then((result) => result.value),
    };
  },
});

function RouteComponent() {
  const { partyId, party } = useCurrentParty();
  const { i18n } = useLingui();
  const shareUrl = getPartyShareUrl(partyId, getSupportedLocale(i18n.locale));
  const { canShare } = Route.useLoaderData();
  const partyName = party.name;
  const accessNoticeId = useId();

  async function onShareParty() {
    if (canShare) {
      trackEvent("party_share_requested");
      await Share.share({
        title: t({ message: `Join ${partyName} on trizum!` }),
        url: shareUrl,
      });

      toast.success(t`Party shared!`);

      return;
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      trackEvent("party_link_copied");
      toast.success(t`Party link copied to clipboard!`);
    } catch {
      prompt(t`Failed to copy party link to clipboard, please copy it manually`, shareUrl);
    }
  }

  return (
    <div className="flex min-h-full flex-col">
      <div className="mt-safe container flex h-16 items-center px-2">
        <BackButton />

        <h1 className="max-h-12 truncate px-4 text-xl font-medium">
          <Trans>Share party</Trans>
        </h1>
      </div>

      <main className="pb-safe-offset-6 container mt-4 flex flex-1 flex-col items-center gap-4 px-4 text-center">
        <div className="w-full max-w-sm space-y-2">
          <h2 className="text-xl font-semibold wrap-anywhere text-neutral-950 dark:text-neutral-50">
            {partyName}
          </h2>
          <p
            id={accessNoticeId}
            className="text-sm text-pretty text-neutral-600 dark:text-neutral-400"
          >
            <Trans>
              Anyone with the QR code or link can view and edit this party. Share only with your
              group.
            </Trans>
          </p>
        </div>

        <figure
          aria-label={t`Invite QR code`}
          aria-describedby={accessNoticeId}
          className="surface flex aspect-square w-full max-w-60 items-center justify-center rounded-3xl p-2"
        >
          <QRCode
            value={shareUrl}
            size="xl"
            className="rounded-xl text-neutral-950 dark:text-neutral-50"
            options={{
              image: getQRCodeImage(),
              imageOptions: {
                hideBackgroundDots: true,
                margin: 0,
                imageSize: 0.4,
              },
              dotsOptions: { color: "currentColor", type: "rounded" },
              cornersSquareOptions: { color: "currentColor", type: "rounded" },
              cornersDotOptions: { color: "currentColor", type: "rounded" },
              backgroundOptions: {
                color: "transparent",
              },
            }}
          />
        </figure>

        <Button
          aria-describedby={accessNoticeId}
          color="accent"
          className="w-full max-w-60 font-medium"
          onPress={() => void onShareParty()}
        >
          {canShare ? (
            <>
              <Icon icon="lucide.share" className="mr-2 h-5 w-5" />
              <Trans>Share party</Trans>
            </>
          ) : (
            <>
              <Icon icon="lucide.copy" className="mr-2 h-5 w-5" />
              <Trans>Copy party link</Trans>
            </>
          )}
        </Button>
      </main>
    </div>
  );
}

function getPartyShareUrl(partyId: string, locale: SupportedLocale) {
  const shareUrl = new URL(getAppLink(`/party/${partyId}`));

  shareUrl.searchParams.set("lang", locale);

  return shareUrl.toString();
}

function getQRCodeImage() {
  // Get color from CSS variable
  const variable = getComputedStyle(document.documentElement).getPropertyValue("--accent-400");

  const color = `oklch(${variable} / 1)`;

  const svg = `<svg width="512" height="512" viewBox="0 0 512 512" fill="none" xmlns="http://www.w3.org/2000/svg">
  <path
    d="M138.738 197.734H356.862C356.862 197.734 397.947 197.734 397.947 166.36C397.947 134.986 356.862 134.986 356.862 134.986C335.199 134.986 311.295 134.986 301.584 161.878M273.945 232.843C273.945 232.843 238.089 317.254 199.245 357.592C185.578 371.785 174.594 377.014 154.425 377.014C134.256 377.014 113.388 366.556 114.087 344.893C114.786 323.23 138.738 323.23 138.738 323.23H176.835M273.945 323.23H356.862"
    stroke="${color}" stroke-width="17.928" stroke-linecap="round" />
</svg>`;

  return `data:image/svg+xml;base64,${btoa(svg)}`;
}
