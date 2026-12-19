import { playSound } from "@trizum/ui/sounds";
import { trackEvent } from "#src/lib/analytics.ts";
import { Trans } from "@lingui/react/macro";
import { useLingui } from "@lingui/react";
import { t } from "@lingui/core/macro";
import { Button } from "@trizum/ui/Button";
import { Icon } from "@trizum/ui/Icon";
import { QRCode } from "@trizum/ui/QRCode";
import {
  ModalSheet,
  ModalSheetHeader,
  ModalSheetContent,
  ModalSheetSection,
} from "@trizum/ui/ModalSheet";
import { useEffect, useId, useState } from "react";
import { Share } from "@capacitor/share";
import { getAppLink } from "#src/lib/link.ts";
import { getSupportedLocale, type SupportedLocale } from "#src/lib/locales.js";

interface SharePartyProps {
  partyId: string;
  partyName: string;
  partyTitle: string;
}

export function SharePartySheet({
  isOpen,
  onOpenChange,
  ...party
}: SharePartyProps & {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <ModalSheet aria-label={t`Share party`} isOpen={isOpen} onOpenChange={onOpenChange}>
      <ModalSheetHeader />
      <ModalSheetContent>
        <SharePartyContent {...party} />
      </ModalSheetContent>
    </ModalSheet>
  );
}

function SharePartyContent({ partyId, partyName, partyTitle }: SharePartyProps) {
  const { i18n } = useLingui();
  const shareUrl = getPartyShareUrl(partyId, getSupportedLocale(i18n.locale));
  const [canShare, setCanShare] = useState(false);
  const [confirmation, setConfirmation] = useState<"share" | "copy">();
  const accessNoticeId = useId();

  useEffect(() => {
    void Share.canShare().then(
      ({ value }) => setCanShare(value),
      () => setCanShare(false),
    );
  }, []);

  useEffect(() => {
    if (!confirmation) return;

    const timer = setTimeout(() => setConfirmation(undefined), 2000);

    return () => clearTimeout(timer);
  }, [confirmation]);

  async function onShareParty() {
    trackEvent("party_share_requested");
    await Share.share({
      title: t({ message: `Join ${partyName} on trizum!` }),
      url: shareUrl,
    });

    setConfirmation("share");
  }

  async function onCopyLink() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      trackEvent("party_link_copied");
      playSound("tap");
      setConfirmation("copy");
    } catch {
      prompt(t`Failed to copy party link to clipboard, please copy it manually`, shareUrl);
    }
  }

  return (
    <ModalSheetSection className="mx-auto flex w-full max-w-md flex-col gap-4 pt-2 [@media(max-height:600px)]:gap-3">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold wrap-anywhere text-neutral-950 dark:text-neutral-50">
          {partyTitle}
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
        className="flex justify-center rounded-3xl bg-white py-4 [@media(max-height:600px)]:py-1"
      >
        <QRCode
          value={shareUrl}
          size="xl"
          showFrame={false}
          className="text-neutral-950"
          options={{
            dotsOptions: { color: "currentColor", type: "rounded" },
            cornersSquareOptions: { color: "currentColor", type: "rounded" },
            cornersDotOptions: { color: "currentColor", type: "rounded" },
            backgroundOptions: {
              color: "transparent",
            },
          }}
        />
      </figure>

      <div className="flex flex-col gap-2">
        {canShare && (
          <Button
            aria-describedby={accessNoticeId}
            color="accent"
            size="lg"
            className="font-medium"
            onPress={() => void onShareParty()}
          >
            <Icon
              icon={confirmation === "share" ? "lucide.check" : "lucide.share"}
              className="mr-2 size-5"
            />
            <Trans>Share party</Trans>
          </Button>
        )}
        <Button
          aria-describedby={accessNoticeId}
          color={canShare ? "neutral" : "accent"}
          size="lg"
          className="font-medium"
          sound={false}
          onPress={() => void onCopyLink()}
        >
          <Icon
            icon={confirmation === "copy" ? "lucide.check" : "lucide.copy"}
            className="mr-2 size-5"
          />
          <Trans>Copy party link</Trans>
        </Button>
        <output className="sr-only">
          {confirmation === "share" && <Trans>Party shared!</Trans>}
          {confirmation === "copy" && <Trans>Party link copied to clipboard!</Trans>}
        </output>
      </div>
    </ModalSheetSection>
  );
}

function getPartyShareUrl(partyId: string, locale: SupportedLocale) {
  const shareUrl = new URL(getAppLink(`/party/${partyId}`));

  shareUrl.searchParams.set("lang", locale);

  return shareUrl.toString();
}
