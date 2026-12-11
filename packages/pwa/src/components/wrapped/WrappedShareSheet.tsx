import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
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
import { getLogger } from "#src/lib/log.js";
import type { PartyWrappedResult } from "#src/lib/partyWrapped.ts";
import {
  WRAPPED_STAGE_HEIGHT,
  WRAPPED_STAGE_WIDTH,
  captureWrappedShareElement,
  copyWrappedText,
  saveWrappedImage,
  shareWrappedImage,
  type WrappedSaveOutcome,
  type WrappedShareCard,
} from "#src/lib/wrappedShare.ts";
import type { Party } from "#src/models/party.ts";
import type { WrappedFormatters } from "./wrappedContent.ts";
import { WrappedShareStage } from "./WrappedShareStage.tsx";

const logger = getLogger("ui", "wrappedShare");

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
  const savedResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [rendered, setRendered] = useState<RenderedCard | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [savedOutcome, setSavedOutcome] = useState<WrappedSaveOutcome | null>(null);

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
      (error) => {
        logger.error("Failed to render Wrapped share image", {
          slideId: card.slideId,
          error: error instanceof Error ? error.message : String(error),
        });

        if (isCurrent) setHasFailed(true);
      },
    );

    return () => {
      isCurrent = false;

      if (url) URL.revokeObjectURL(url);
    };
  }, [attempt, card]);

  useEffect(
    () => () => {
      if (savedResetTimerRef.current) clearTimeout(savedResetTimerRef.current);
    },
    [],
  );

  function retryCapture() {
    setHasFailed(false);
    setRendered(null);
    setAttempt((count) => count + 1);
  }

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
                message: "Image downloaded and caption copied",
              })
            : t`Image downloaded`,
        );

        return;
      }

      onShared();
    } catch (error) {
      logger.error("Failed to share Wrapped image", {
        slideId: card.slideId,
        error: error instanceof Error ? error.message : String(error),
      });
      toast.error(t`The image could not be shared. Try saving it instead.`);
    }
  }

  async function save() {
    if (!rendered || saveState === "saving") return;

    setSaveState("saving");

    try {
      const outcome = await saveWrappedImage({ blob: rendered.blob, fileName });

      trackEvent("party_wrapped_share_requested");
      setSavedOutcome(outcome);
      setSaveState("saved");

      if (savedResetTimerRef.current) clearTimeout(savedResetTimerRef.current);
      savedResetTimerRef.current = setTimeout(() => {
        setSaveState("idle");
      }, 2500);

      toast.success(
        outcome === "saved-to-photos"
          ? t({
              comment: "Toast after saving a Wrapped image into the phone's photo gallery",
              message: "Saved to Photos",
            })
          : t`Image downloaded`,
      );
    } catch (error) {
      logger.error("Failed to save Wrapped image", {
        slideId: card.slideId,
        error: error instanceof Error ? error.message : String(error),
      });
      setSaveState("idle");
      toast.error(t`The image could not be saved.`);
    }
  }

  async function copy() {
    if (await copyWrappedText(card.shareText)) {
      toast.success(t`Caption copied`);
    } else {
      toast.error(t`The caption could not be copied`);
    }
  }

  // Portal the capture stage directly to `document.body` at (0, 0) so ModalSheet's transform and
  // overflow clipping never hide or break layout/font rasterization in mobile WebViews.
  const capturePortal =
    !rendered && !hasFailed && typeof document !== "undefined"
      ? createPortal(
          <div
            aria-hidden="true"
            className="pointer-events-none fixed top-0 left-0 -z-10 overflow-hidden opacity-0"
            style={{ width: WRAPPED_STAGE_WIDTH, height: WRAPPED_STAGE_HEIGHT }}
          >
            <WrappedShareStage
              key={attempt}
              stageRef={stageRef}
              wrapped={wrapped}
              card={card}
              format={format}
              party={party}
            />
          </div>,
          document.body,
        )
      : null;

  const saveLabel =
    saveState === "saving" ? (
      <Trans>Saving…</Trans>
    ) : saveState === "saved" ? (
      savedOutcome === "saved-to-photos" ? (
        <Trans>Saved to Photos</Trans>
      ) : (
        <Trans>Image downloaded</Trans>
      )
    ) : (
      <Trans>Save image</Trans>
    );

  const saveIcon = saveState === "saved" ? "lucide.check" : "lucide.download";

  return (
    <div className="flex flex-col gap-4 pt-2">
      {capturePortal}

      <ModalSheetSection>
        <div className="flex justify-center rounded-3xl bg-neutral-100 p-4 dark:bg-neutral-800">
          {rendered ? (
            <img
              src={rendered.url}
              alt={card.headline}
              width={WRAPPED_STAGE_WIDTH}
              height={WRAPPED_STAGE_HEIGHT}
              className="shadow-overlay aspect-[9/16] h-[min(50dvh,25rem)] w-auto shrink-0 rounded-2xl object-cover"
            />
          ) : hasFailed ? (
            <div className="flex aspect-[9/16] h-[min(50dvh,25rem)] w-auto shrink-0 flex-col items-center justify-center gap-3 rounded-2xl p-6 text-center text-sm text-neutral-600 dark:text-neutral-400">
              <Icon icon="lucide.image-off" width={24} height={24} />
              <p>
                <Trans>
                  Could not generate the preview image. You can retry or copy the caption.
                </Trans>
              </p>
              <Button color="neutral" size="sm" onPress={retryCapture}>
                <Trans>Try again</Trans>
              </Button>
            </div>
          ) : (
            <Skeleton className="aspect-[9/16] h-[min(50dvh,25rem)] w-auto shrink-0 rounded-2xl" />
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
        <ModalSheetAction
          icon={saveIcon}
          isDisabled={!rendered || saveState === "saving"}
          onPress={() => void save()}
        >
          {saveLabel}
        </ModalSheetAction>
        <ModalSheetAction icon="lucide.copy" onPress={() => void copy()}>
          <Trans>Copy caption</Trans>
        </ModalSheetAction>
      </ModalSheetActions>
    </div>
  );
}
