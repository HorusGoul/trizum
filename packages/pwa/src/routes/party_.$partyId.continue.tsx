import { playSound } from "@trizum/ui/sounds";
import { parentAt } from "#src/lib/routeParents.ts";
import { ButtonLink } from "@trizum/ui/ButtonLink";
import { createFileRoute, redirect, useNavigate } from "@trizum/router";
import { Capacitor } from "@capacitor/core";
import { isValidDocumentId } from "@automerge/automerge-repo/slim";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { toast } from "sonner";
import { analyticsCampaignSchema } from "@trizum/analytics";
import { Button } from "@trizum/ui/Button";
import { Icon } from "@trizum/ui/Icon";
import { QRCode } from "@trizum/ui/QRCode";
import { Alert, AlertDescription } from "@trizum/ui/Alert";
import { createAiInviteUrl, parseAiInviteSearch } from "#src/lib/aiInvite.ts";
import { detectMobilePlatform, getAppStoreUrl, type MobilePlatform } from "#src/lib/appStores.ts";
import { getAppLink } from "#src/lib/link.ts";
import { guardPartyExists } from "#src/lib/guards.ts";
import { trackEvent } from "#src/lib/analytics.ts";
import { PartyPendingComponent } from "#src/components/PartyPendingComponent.tsx";

const qrOptions = {
  backgroundOptions: { color: "#ffffff" },
  dotsOptions: { color: "#000000" },
  cornersSquareOptions: { color: "#000000" },
  cornersDotOptions: { color: "#000000" },
};

export const Route = createFileRoute("/party_/$partyId/continue")({
  parent: parentAt("/"),
  component: AiInvite,
  pendingComponent: PartyPendingComponent,
  validateSearch: parseAiInviteSearch,
  beforeLoad: ({ params }) => {
    if (!isValidDocumentId(params.partyId)) throw redirect({ to: "/join", replace: true });

    if (Capacitor.isNativePlatform())
      throw redirect({ to: "/party/$partyId", params, search: { tab: "expenses" }, replace: true });
  },
  loader: async ({ context, params }) => ({
    party: await guardPartyExists(params.partyId, context),
  }),
});

function StoreLink({ platform }: { platform: MobilePlatform }) {
  return (
    <ButtonLink
      href={getAppStoreUrl(platform)}
      target="_blank"
      rel="noopener noreferrer"
      referrerPolicy="no-referrer"
      color="accent"
      size="lg"
      // A keyboard press opens the store on key down, and the key up that would
      // complete a press can land in the new tab. The click always happens here.
      onClickCapture={() =>
        trackEvent(
          platform === "ios" ? "ai_handoff_app_store_requested" : "ai_handoff_play_store_requested",
        )
      }
      className="gap-3 px-5 font-semibold"
    >
      <Icon
        icon={platform === "ios" ? "brand.app-store" : "brand.google-play"}
        className="size-5"
      />
      {platform === "ios" ? (
        <Trans>Download on the App Store</Trans>
      ) : (
        <Trans>Get it on Google Play</Trans>
      )}
    </ButtonLink>
  );
}

function AiInvite() {
  const { party } = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = useNavigate();
  const { t } = useLingui();
  const [copyFailed, setCopyFailed] = useState(false);
  const platform = detectMobilePlatform(navigator.userAgent, navigator.maxTouchPoints);
  const campaign = analyticsCampaignSchema.safeParse(search);

  const inviteUrl = createAiInviteUrl(
    getAppLink("/"),
    party.id,
    campaign.success ? campaign.data : undefined,
  );

  return (
    <main className="container flex min-h-full flex-col gap-8 px-5 py-8 sm:justify-center sm:px-8 sm:py-12">
      <header className="flex flex-col gap-6">
        <div className="flex items-center gap-3">
          <img
            src="/pwa-64x64.png"
            srcSet="/pwa-192x192.png 3x"
            alt=""
            width={48}
            height={48}
            className="size-12 rounded-xl"
          />
          <span className="text-2xl font-bold tracking-tight">trizum</span>
        </div>
        <div className="space-y-4">
          <div className="space-y-2">
            <h1 className="text-3xl font-bold tracking-tight">
              <Trans>Your party is ready</Trans>
            </h1>
            <h2 className="flex items-start gap-3 text-xl leading-7 font-semibold">
              {party.symbol && <span className="shrink-0">{party.symbol}</span>}
              <span className="min-w-0 wrap-anywhere">{party.name}</span>
            </h2>
          </div>
          <p className="leading-relaxed text-neutral-600 dark:text-neutral-400">
            <Trans>
              Get the app to add expenses together with your group and settle up in a few taps.
            </Trans>
          </p>
        </div>
      </header>

      <div className="space-y-4">
        <div className={platform ? "grid gap-3" : "grid gap-3 sm:grid-cols-2"}>
          {platform !== "android" && <StoreLink platform="ios" />}
          {platform !== "ios" && <StoreLink platform="android" />}
        </div>
        <p className="text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
          <Trans>
            After installing, reopen this invite to join your group. No account is needed.
          </Trans>
        </p>
      </div>

      {!platform && (
        <section className="surface flex flex-col items-center gap-3 rounded-3xl p-5">
          <h3 className="font-medium">
            <Trans>Open this invite on your phone</Trans>
          </h3>
          <figure aria-label={t`Invite QR code`} className="rounded-2xl bg-white p-2">
            <QRCode value={inviteUrl} size="xl" options={qrOptions} />
          </figure>
        </section>
      )}

      <div className="space-y-3">
        <Button
          color="neutral"
          pressAction={async () => {
            trackEvent("ai_handoff_web_continue_requested");

            await navigate({
              to: "/party/$partyId",
              params: { partyId: party.id },
              search: { tab: "expenses" },
              replace: true,
            });
          }}
        >
          <Trans>Continue on the web</Trans>
        </Button>
        <Button
          sound={false}
          pressAction={async () => {
            setCopyFailed(false);

            try {
              await navigator.clipboard.writeText(inviteUrl);
              trackEvent("party_link_copied");
              playSound("tap");
              toast.success(t`Party link copied to clipboard!`);
            } catch {
              setCopyFailed(true);
            }
          }}
        >
          <Icon icon="lucide.copy" className="mr-2 size-4" />
          <Trans>Copy invite link</Trans>
        </Button>
        {copyFailed && (
          <Alert>
            <AlertDescription>
              <Trans>Select this link to copy your invite:</Trans>
              <code className="break-all select-all">{inviteUrl}</code>
            </AlertDescription>
          </Alert>
        )}
      </div>
    </main>
  );
}
