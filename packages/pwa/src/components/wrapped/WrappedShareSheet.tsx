import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@trizum/ui/Button";
import { Icon } from "@trizum/ui/Icon";
import {
  ModalSheet,
  ModalSheetAction,
  ModalSheetActions,
  ModalSheetContent,
  ModalSheetDescription,
  ModalSheetHeader,
  ModalSheetSection,
  ModalSheetTitle,
} from "@trizum/ui/ModalSheet";
import { Skeleton } from "@trizum/ui/Skeleton";
import { trackEvent } from "#src/lib/analytics.ts";
import type { PartyWrappedResult } from "#src/lib/partyWrapped.ts";
import {
  captureWrappedShareElement,
  copyWrappedText,
  downloadWrappedImage,
  shareWrappedImage,
  type WrappedShareCard,
} from "#src/lib/wrappedShare.ts";
import type { Party } from "#src/models/party.ts";
import type { WrappedFormatters } from "./wrappedContent.ts";
import { WrappedShareStage } from "./WrappedShareStage.tsx";

interface WrappedShareSheetProps {
  wrapped: PartyWrappedResult;
  /** The card captured when Share was pressed; stays fixed while the sheet is open. */
  card: WrappedShareCard | null;
  format: WrappedFormatters;
  party: Pick<Party, "name" | "symbol" | "participants">;
  fileName: string;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}

export function WrappedShareSheet({
  wrapped,
  card,
  format,
  party,
  fileName,
  isOpen,
  onOpenChange,
}: WrappedShareSheetProps) {
  return (
    <ModalSheet isOpen={isOpen} onOpenChange={onOpenChange}>
      <ModalSheetHeader>
        <ModalSheetSection>
          <ModalSheetTitle>
            <Trans>Share this slide</Trans>
          </ModalSheetTitle>
          <ModalSheetDescription className="mt-1">
            <Trans>A story-sized image, ready for your group chat.</Trans>
          </ModalSheetDescription>
        </ModalSheetSection>
      </ModalSheetHeader>
      <ModalSheetContent>
        {card ? (
          <WrappedSharePreview
            key={`${card.slideId}:${fileName}`}
            wrapped={wrapped}
            card={card}
            format={format}
            party={party}
            fileName={fileName}
            onShared={() => onOpenChange(false)}
          />
        ) : null}
      </ModalSheetContent>
    </ModalSheet>
  );
}

interface RenderedCard {
  blob: Blob;
  url: string;
}

function WrappedSharePreview({
  wrapped,
  card,
  format,
  party,
  fileName,
  onShared,
}: {
  wrapped: PartyWrappedResult;
  card: WrappedShareCard;
  format: WrappedFormatters;
  party: Pick<Party, "name" | "symbol" | "participants">;
  fileName: string;
  onShared: () => void;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [rendered, setRendered] = useState<RenderedCard | null>(null);
  const [hasFailed, setHasFailed] = useState(false);

  useEffect(() => {
    const node = stageRef.current;

    if (!node) return;

    let isCurrent = true;
    let url: string | null = null;

    captureWrappedShareElement(node, card.palette.canvas).then(
      (blob) => {
        if (!isCurrent) return;

        url = URL.createObjectURL(blob);
        setRendered({ blob, url });
      },
      () => {
        if (isCurrent) setHasFailed(true);
      },
    );

    return () => {
      isCurrent = false;

      if (url) URL.revokeObjectURL(url);
    };
  }, [card]);

  async function share() {
    if (!rendered) return;

    try {
      const outcome = await shareWrappedImage({
        blob: rendered.blob,
        fileName,
        title: card.shareTitle,
        text: card.shareText,
      });

      if (outcome === "cancelled") return;

      trackEvent("party_wrapped_share_requested");

      if (outcome === "downloaded") {
        const copied = await copyWrappedText(card.shareText);

        toast.success(
          copied
            ? t({
                comment: "Toast after the Wrapped image downloaded and its caption was copied",
                message: "Image saved and caption copied",
              })
            : t`Image saved`,
        );

        return;
      }

      onShared();
    } catch {
      toast.error(t`The image could not be shared. Try saving it instead.`);
    }
  }

  function save() {
    if (!rendered) return;

    downloadWrappedImage(rendered.blob, fileName);
    trackEvent("party_wrapped_share_requested");
    toast.success(t`Image saved`);
  }

  async function copy() {
    if (await copyWrappedText(card.shareText)) {
      toast.success(t`Caption copied`);
    } else {
      toast.error(t`The caption could not be copied`);
    }
  }

  return (
    <div className="flex flex-col gap-4 pt-2">
      {/* Off-screen 9:16 React slide stage captured to 1080×1920 PNG. */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed top-0 -left-[9999px] overflow-hidden"
      >
        <WrappedShareStage
          stageRef={stageRef}
          wrapped={wrapped}
          card={card}
          format={format}
          party={party}
        />
      </div>

      <ModalSheetSection>
        <div className="flex justify-center rounded-3xl bg-neutral-100 p-4 dark:bg-neutral-800">
          {rendered ? (
            <img
              src={rendered.url}
              alt={card.headline}
              className="shadow-overlay aspect-[9/16] h-[min(52dvh,26rem)] rounded-2xl object-cover"
            />
          ) : hasFailed ? (
            <div className="flex aspect-[9/16] h-[min(52dvh,26rem)] flex-col items-center justify-center gap-2 rounded-2xl p-6 text-center text-sm text-neutral-600 dark:text-neutral-400">
              <Icon icon="lucide.image-off" width={24} height={24} />
              <Trans>This browser could not draw the image. You can still copy the caption.</Trans>
            </div>
          ) : (
            <Skeleton className="aspect-[9/16] h-[min(52dvh,26rem)] rounded-2xl" />
          )}
        </div>
      </ModalSheetSection>

      <ModalSheetSection>
        <Button
          color="accent"
          size="lg"
          className="w-full gap-2 font-semibold"
          isDisabled={!rendered}
          pressAction={share}
        >
          <Icon icon="lucide.share" width={18} height={18} />
          <Trans>Share image</Trans>
        </Button>
      </ModalSheetSection>

      <ModalSheetActions>
        <ModalSheetAction icon="lucide.download" isDisabled={!rendered} onPress={save}>
          <Trans>Save image</Trans>
        </ModalSheetAction>
        <ModalSheetAction icon="lucide.copy" onPress={() => void copy()}>
          <Trans>Copy caption</Trans>
        </ModalSheetAction>
      </ModalSheetActions>
    </div>
  );
}
