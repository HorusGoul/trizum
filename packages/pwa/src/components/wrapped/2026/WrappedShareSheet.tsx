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
import { TrizumSpinner } from "@trizum/ui/TrizumSpinner";
import { cn } from "@trizum/ui/utils";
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
} from "#src/lib/wrappedShare.ts";
import type { Party } from "#src/models/party.ts";
import type { WrappedFormatters } from "./wrappedContent.ts";
import { WrappedShareStage } from "./WrappedShareStage.tsx";
import type { WrappedShareCard } from "./wrappedTheme.ts";

const logger = getLogger("ui", "wrappedShare");

/**
 * Safety fallback slightly longer than `sheetTweenConfig.duration` (500ms) so image capture
 * still kicks off if `onOpenEnd` is skipped (e.g. under reduced motion).
 */
const SHEET_SETTLE_FALLBACK_MS = 600;

export interface WrappedCachedShareImage {
  fingerprint: string;
  blob: Blob;
  url: string;
}

function getShareCardFingerprint(card: WrappedShareCard, fileName: string) {
  return JSON.stringify({
    slideId: card.slideId,
    fileName,
    eyebrow: card.eyebrow,
    headline: card.headline,
    visual: card.visual,
    shareText: card.shareText,
  });
}

interface WrappedShareSheetProps {
  wrapped: PartyWrappedResult;
  /** The card captured when Share was pressed; stays fixed while the sheet is open. */
  card: WrappedShareCard | null;
  format: WrappedFormatters;
  party: Pick<Party, "name" | "symbol" | "participants">;
  fileName: string;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /** Per-visit cache of rendered PNG images keyed by slide fingerprint. */
  shareCache?: Map<string, WrappedCachedShareImage>;
}

export function WrappedShareSheet({
  wrapped,
  card,
  format,
  party,
  fileName,
  isOpen,
  onOpenChange,
  shareCache,
}: WrappedShareSheetProps) {
  const [isSheetSettled, setIsSheetSettled] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    const timer = setTimeout(() => {
      setIsSheetSettled(true);
    }, SHEET_SETTLE_FALLBACK_MS);

    return () => {
      clearTimeout(timer);
      setIsSheetSettled(false);
    };
  }, [isOpen]);

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) setIsSheetSettled(false);

    onOpenChange(nextOpen);
  }

  return (
    <ModalSheet
      isOpen={isOpen}
      onOpenChange={handleOpenChange}
      onOpenEnd={() => setIsSheetSettled(true)}
    >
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
            key={`${card.slideId}:${getShareCardFingerprint(card, fileName)}`}
            wrapped={wrapped}
            card={card}
            format={format}
            party={party}
            fileName={fileName}
            canCapture={isOpen && isSheetSettled}
            shareCache={shareCache}
            onShared={() => handleOpenChange(false)}
          />
        ) : null}
      </ModalSheetContent>
    </ModalSheet>
  );
}

function WrappedSharePreview({
  wrapped,
  card,
  format,
  party,
  fileName,
  canCapture,
  shareCache,
  onShared,
}: {
  wrapped: PartyWrappedResult;
  card: WrappedShareCard;
  format: WrappedFormatters;
  party: Pick<Party, "name" | "symbol" | "participants">;
  fileName: string;
  canCapture: boolean;
  shareCache?: Map<string, WrappedCachedShareImage>;
  onShared: () => void;
}) {
  const fingerprint = getShareCardFingerprint(card, fileName);
  const slotKey = card.slideId;

  const stageRef = useRef<HTMLDivElement>(null);
  const savedResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [rendered, setRendered] = useState<WrappedCachedShareImage | null>(() => {
    const cached = shareCache?.get(slotKey);

    return cached?.fingerprint === fingerprint ? cached : null;
  });

  const [isImageLoaded, setIsImageLoaded] = useState(
    () => shareCache?.get(slotKey)?.fingerprint === fingerprint,
  );

  const [hasFailed, setHasFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [savedOutcome, setSavedOutcome] = useState<WrappedSaveOutcome | null>(null);

  const shouldMountStage = !rendered && !hasFailed && canCapture;

  useEffect(() => {
    if (!shouldMountStage) return;

    const node = stageRef.current;

    if (!node) return;

    let isCurrent = true;
    let localUrl: string | null = null;

    captureWrappedShareElement(node, card.palette.canvas).then(
      (blob) => {
        if (!isCurrent) return;

        const url = URL.createObjectURL(blob);
        const next: WrappedCachedShareImage = { fingerprint, blob, url };

        if (shareCache) {
          const previous = shareCache.get(slotKey);

          if (previous) URL.revokeObjectURL(previous.url);
          shareCache.set(slotKey, next);
        } else {
          localUrl = url;
        }

        setRendered(next);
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

      if (localUrl) URL.revokeObjectURL(localUrl);
    };
  }, [attempt, card, fingerprint, shareCache, shouldMountStage, slotKey]);

  useEffect(
    () => () => {
      if (savedResetTimerRef.current) clearTimeout(savedResetTimerRef.current);
    },
    [],
  );

  function retryCapture() {
    setHasFailed(false);
    setRendered(null);
    setIsImageLoaded(false);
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

  // Wait until the ModalSheet entrance finishes before mounting the off-screen export stage so
  // React rendering and DOM-to-PNG cloning never compete with the sheet's slide-up animation.
  const capturePortal =
    shouldMountStage && typeof document !== "undefined"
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
          {hasFailed ? (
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
            <div className="relative aspect-[9/16] h-[min(50dvh,25rem)] w-auto shrink-0 rounded-2xl">
              {!isImageLoaded ? (
                <output
                  aria-live="polite"
                  className="absolute inset-0 flex flex-col items-center justify-center gap-3"
                >
                  <Skeleton className="absolute inset-0 size-full rounded-2xl" />
                  <TrizumSpinner
                    size={34}
                    className="relative z-10 text-neutral-700 dark:text-neutral-200"
                  />
                  <span className="relative z-10 text-xs font-medium text-neutral-600 dark:text-neutral-300">
                    <Trans comment="Status label inside the Wrapped share preview skeleton while the PNG is being generated">
                      Preparing image…
                    </Trans>
                  </span>
                </output>
              ) : null}

              {rendered ? (
                <img
                  src={rendered.url}
                  alt={card.headline}
                  width={WRAPPED_STAGE_WIDTH}
                  height={WRAPPED_STAGE_HEIGHT}
                  onLoad={() => setIsImageLoaded(true)}
                  className={cn(
                    "shadow-overlay relative z-10 size-full rounded-2xl object-cover transition-opacity duration-200 ease-out",
                    isImageLoaded ? "opacity-100" : "opacity-0",
                  )}
                />
              ) : null}
            </div>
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
