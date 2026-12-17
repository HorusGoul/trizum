import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import {
  AnimatePresence,
  LazyMotion,
  animate,
  domMax,
  m,
  useMotionValue,
  useReducedMotion,
  type AnimationPlaybackControls,
  type MotionValue,
  type PanInfo,
  type TapInfo,
} from "motion/react";
import {
  Suspense,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Button } from "@trizum/ui/Button";
import { Icon } from "@trizum/ui/Icon";
import { IconButton } from "@trizum/ui/IconButton";
import { cancelIdleCallback, requestIdleCallback } from "@trizum/ui/requestIdleCallback";
import { cn } from "@trizum/ui/utils";
import { useBackNavigation } from "#src/hooks/useBackNavigation.ts";
import { useCurrentParticipant } from "#src/hooks/useCurrentParticipant.ts";
import { useCurrentParty } from "#src/hooks/useParty.ts";
import { useMultipleSuspenseDocument } from "#src/lib/automerge/suspense-hooks.ts";
import { calculatePartyWrapped } from "#src/lib/partyWrapped.ts";
import { getWrappedShareFileName, warmWrappedShareFonts } from "#src/lib/wrappedShare.ts";
import { DEFAULT_PARTY_SYMBOL, type PartyExpenseChunk } from "#src/models/party.ts";
import type { WrappedEditionProps } from "../editions.ts";
import {
  buildWrappedShareCards,
  createWrappedFormatters,
  refreshWrappedCountdownCard,
} from "./wrappedContent.ts";
import { WrappedShareSheet, type WrappedCachedShareImage } from "./WrappedShareSheet.tsx";
import { WRAPPED_SLIDE_COMPONENTS } from "./wrappedSlideRegistry.ts";
import { WRAPPED_EASE_OUT } from "./wrappedMotion.ts";
import {
  WRAPPED_INK,
  WRAPPED_PALETTES,
  getWrappedChromeInk,
  type WrappedPalette,
  type WrappedShareCard,
  type WrappedSlideId,
} from "./wrappedTheme.ts";
import {
  Eyebrow,
  Halftone,
  PaperGrain,
  PosterHeadline,
  PosterLayer,
  Reveal,
  SpinBurst,
  Squiggle,
} from "./WrappedVisuals.tsx";
import { WRAPPED_PILL } from "./wrappedInk.ts";

const { paper, ink, lime, pink, cobalt, vermilion } = WRAPPED_INK;

/** Round chrome buttons: a paper disc with an ink keyline reads on every canvas. */
const CHROME_BUTTON = cn(WRAPPED_PILL.paper, "size-10 shadow-[2px_2px_0_#111111]");

/** Seconds each slide stays before the story moves on. */
const SLIDE_DURATION = 7.5;

/** A press longer than this is a hold to pause, not a tap to navigate. */
const HOLD_THRESHOLD_MS = 280;

/** Distance ratio or flick velocity (px/s) that commits a swipe to the adjacent slide. */
const SWIPE_COMMIT_RATIO = 0.22;
const SWIPE_COMMIT_VELOCITY = 420;

/** This edition is permanently pinned to 2026 so archived links always replay 2026. */
const WRAPPED_2026_YEAR = 2026;

export function PartyWrappedView(props: WrappedEditionProps) {
  return (
    <Suspense fallback={<div className="h-[100dvh]" style={{ backgroundColor: ink }} />}>
      <LazyMotion features={domMax}>
        <PartyWrappedContent {...props} />
      </LazyMotion>
    </Suspense>
  );
}

function subscribeToVisibility(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);

  return () => document.removeEventListener("visibilitychange", onChange);
}

function clampSlide(index: number, lastSlide: number) {
  return Math.min(Math.max(index, 0), lastSlide);
}

function PartyWrappedContent({ initialSlide, startPaused }: WrappedEditionProps) {
  const { party } = useCurrentParty();
  const participant = useCurrentParticipant();
  const { i18n } = useLingui();
  const goBack = useBackNavigation();
  const reduceMotion = useReducedMotion();

  const chunkDocuments = useMultipleSuspenseDocument<PartyExpenseChunk>(
    party.chunkRefs.map((chunkRef) => chunkRef.chunkId),
    { required: true },
  );

  // Fixed for the visit, so balances don't drift while the story plays.
  const [now] = useState(() => new Date());

  const wrapped = calculatePartyWrapped({
    expenses: chunkDocuments.flatMap(({ doc }) => doc.expenses),
    participants: party.participants,
    currentParticipantId: participant.id,
    year: WRAPPED_2026_YEAR,
    now,
  });

  const format = createWrappedFormatters(i18n.locale, party.currency);
  const partyInfo = { name: party.name, symbol: party.symbol ?? DEFAULT_PARTY_SYMBOL };
  const cards = buildWrappedShareCards({ wrapped, party: partyInfo, format });
  const lastSlide = Math.max(0, cards.length - 1);

  const [rawSlide, setSlide] = useState(() => clampSlide(initialSlide, lastSlide));
  const slide = clampSlide(rawSlide, lastSlide);
  /**
   * Coordinate origin for the horizontal track (`left: (index - anchor) * 100%`).
   * Keeping the origin at the settled slide ensures `trackX` only ever travels ±1 screen width
   * instead of growing to 14× width on high-DPI mobile GPUs.
   */
  const [rawAnchor, setAnchor] = useState(() => clampSlide(initialSlide, lastSlide));
  const anchor = clampSlide(rawAnchor, lastSlide);
  /** Additional slide indices kept mounted on the horizontal track while dragging or settling. */
  const [extraMounted, setExtraMounted] = useState<number[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isUserPaused, setIsUserPaused] = useState(startPaused);
  const [isHolding, setIsHolding] = useState(false);
  const [shareCard, setShareCard] = useState<WrappedShareCard | null>(null);
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [shareCache] = useState(() => new Map<string, WrappedCachedShareImage>());

  const isDocumentHidden = useSyncExternalStore(
    subscribeToVisibility,
    () => document.hidden,
    () => false,
  );

  const progress = useMotionValue(0);
  const trackX = useMotionValue(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const slideRef = useRef(slide);
  const anchorRef = useRef(anchor);
  const isDraggingRef = useRef(false);
  const dragOriginSlideRef = useRef(slide);
  const dragStartTrackXRef = useRef(0);
  const pressStartedAtRef = useRef(0);
  // Motion reports the release of a pan as a tap too; a swipe must not also tap-navigate.
  const didDragRef = useRef(false);
  const panLockedAxisRef = useRef<"x" | "y" | null>(null);
  const trackAnimRef = useRef<AnimationPlaybackControls | null>(null);

  useLayoutEffect(() => {
    slideRef.current = slide;
    anchorRef.current = anchor;
  }, [anchor, slide]);

  const hasActivity = wrapped.hasActivity;

  const isPaused =
    isUserPaused || isHolding || isDragging || isShareOpen || isDocumentHidden || !hasActivity;

  const card = cards[slide];
  const palette = hasActivity ? card.palette : WRAPPED_PALETTES.cover;
  const chrome = getWrappedChromeInk(palette);
  const slideId = card.slideId;

  function getStageWidth() {
    return stageRef.current?.clientWidth || window.innerWidth || 390;
  }

  function stopTrackAnimation() {
    trackAnimRef.current?.stop();
    trackAnimRef.current = null;
  }

  // Re-zero `trackX` and DOM transform in the exact same layout commit as `anchor` changing so
  // Motion's rAF flush cannot lag one frame behind React's `left` update.
  useLayoutEffect(() => {
    trackX.jump(0);

    if (trackRef.current) {
      trackRef.current.style.transform = "none";
    }
  }, [anchor, trackX]);

  useEffect(() => () => stopTrackAnimation(), []);

  useEffect(
    () => () => {
      for (const entry of shareCache.values()) {
        URL.revokeObjectURL(entry.url);
      }

      shareCache.clear();
    },
    [shareCache],
  );

  useEffect(() => {
    if (!hasActivity) return;

    const handle = requestIdleCallback(
      () => {
        warmWrappedShareFonts();
      },
      { timeout: 2000 },
    );

    return () => cancelIdleCallback(handle);
  }, [hasActivity]);

  function getIndicesInViewport(width: number, currentAnchor: number) {
    const currentPos = currentAnchor - trackX.get() / Math.max(1, width);
    const low = clampSlide(Math.floor(currentPos), lastSlide);
    const high = clampSlide(Math.ceil(currentPos), lastSlide);

    return low === high ? [low] : [low, high];
  }

  function settleAt(target: number) {
    trackAnimRef.current = null;
    setIsDragging(false);
    setExtraMounted([]);
    setAnchor(target);

    if (target === anchorRef.current) {
      trackX.jump(0);
    }
  }

  function goTo(index: number) {
    const next = clampSlide(index, lastSlide);
    const width = getStageWidth();

    // Pressing Back on the cover (or Forward on the last slide) when settled is a no-op
    // and must not stop the active progress timer.
    if (next === slide && !isDraggingRef.current && trackAnimRef.current === null) {
      return;
    }

    stopTrackAnimation();
    // `jump` also stops the running fill, so it cannot overwrite the reset.
    progress.jump(0);

    if (next === slide) {
      settleAt(slide);

      return;
    }

    // Non-adjacent jumps (such as Replay from the summary receipt back to the cover) snap
    // directly so the track never sweeps across unmounted intermediate slots.
    if (reduceMotion || Math.abs(next - slide) > 1) {
      setSlide(next);
      settleAt(next);

      return;
    }

    const currentAnchor = anchorRef.current;
    const targetX = -(next - currentAnchor) * width;
    const visibleNow = getIndicesInViewport(width, currentAnchor);
    const keep = Array.from(new Set([...visibleNow, slide, next]));

    setExtraMounted(keep);
    setSlide(next);

    trackAnimRef.current = animate(trackX, targetX, {
      duration: 0.36,
      ease: WRAPPED_EASE_OUT,
      onComplete: () => settleAt(next),
    });
  }

  function openShare() {
    setShareCard(card.slideId === "countdown" ? refreshWrappedCountdownCard(card, format) : card);
    setIsShareOpen(true);
  }

  function replay() {
    setIsUserPaused(false);
    goTo(0);
  }

  const advance = useEffectEvent(() => {
    if (slide < lastSlide) goTo(slide + 1);
  });

  useEffect(() => {
    if (isPaused) return;

    const remaining = Math.max(0, 1 - progress.get()) * SLIDE_DURATION;

    const controls = animate(progress, 1, {
      duration: remaining,
      ease: "linear",
      onComplete: advance,
    });

    return () => controls.stop();
  }, [isPaused, progress, slide]);

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (isShareOpen || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }

    const target = event.target instanceof Element ? event.target : null;

    if (target?.closest("input, textarea, select, [contenteditable='true']")) return;

    switch (event.key) {
      case "ArrowRight":
        event.preventDefault();
        goTo(slide + 1);
        break;
      case "ArrowLeft":
        event.preventDefault();
        goTo(slide - 1);
        break;
      case " ":
        // A focused button already answers Space.
        if (target?.closest("button, a, [role='button']")) return;

        event.preventDefault();
        setIsUserPaused((paused) => !paused);
        break;
      case "Escape":
        event.preventDefault();
        goBack();
        break;
    }
  });

  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);

    window.addEventListener("keydown", listener);

    return () => window.removeEventListener("keydown", listener);
  }, []);

  function onTapStart() {
    pressStartedAtRef.current = performance.now();
    didDragRef.current = false;
    panLockedAxisRef.current = null;
    setIsHolding(true);
  }

  function onTap(event: MouseEvent | TouchEvent | PointerEvent, info: TapInfo) {
    setIsHolding(false);

    const target = event.target instanceof Element ? event.target : null;

    if (didDragRef.current || target?.closest("button, a, [role='button'], input")) return;

    if (performance.now() - pressStartedAtRef.current > HOLD_THRESHOLD_MS) return;

    const rect = stageRef.current?.getBoundingClientRect();

    if (!rect) return;

    const x = info.point.x - window.scrollX - rect.left;

    goTo(x < rect.width * 0.3 ? slide - 1 : slide + 1);
  }

  function onPanStart(event: PointerEvent) {
    const target = event.target instanceof Element ? event.target : null;

    if (target?.closest("button, a, [role='button'], input")) {
      panLockedAxisRef.current = "y";

      return;
    }

    stopTrackAnimation();
    panLockedAxisRef.current = null;
    dragOriginSlideRef.current = slideRef.current;
    dragStartTrackXRef.current = trackX.get();
  }

  function onPan(_: PointerEvent, info: PanInfo) {
    if (!hasActivity) return;

    if (panLockedAxisRef.current === null) {
      if (Math.abs(info.offset.x) < 6 && Math.abs(info.offset.y) < 6) return;

      panLockedAxisRef.current = Math.abs(info.offset.x) >= Math.abs(info.offset.y) ? "x" : "y";
    }

    if (panLockedAxisRef.current !== "x") return;

    didDragRef.current = true;
    const width = getStageWidth();
    const origin = dragOriginSlideRef.current;
    const currentAnchor = anchorRef.current;

    if (!isDraggingRef.current) {
      isDraggingRef.current = true;
      setIsDragging(true);
      setIsHolding(false);

      // Mount both immediate neighbors once for the entire drag so reversing direction never remounts.
      const windowIndices = [
        clampSlide(origin - 1, lastSlide),
        origin,
        clampSlide(origin + 1, lastSlide),
        ...getIndicesInViewport(width, currentAnchor),
      ];

      setExtraMounted(Array.from(new Set(windowIndices)));
    }

    const rawX = dragStartTrackXRef.current + info.offset.x;
    const minSlideX = -(clampSlide(origin + 1, lastSlide) - currentAnchor) * width;
    const maxSlideX = -(clampSlide(origin - 1, lastSlide) - currentAnchor) * width;
    const firstSlideX = -(0 - currentAnchor) * width;
    const lastSlideX = -(lastSlide - currentAnchor) * width;

    // Rubber-band past the first or last slide; clamp cleanly within the mounted neighbor window.
    if (origin === 0 && rawX > firstSlideX) {
      trackX.set(firstSlideX + (rawX - firstSlideX) * 0.22);
    } else if (origin === lastSlide && rawX < lastSlideX) {
      trackX.set(lastSlideX + (rawX - lastSlideX) * 0.22);
    } else {
      trackX.set(Math.min(maxSlideX, Math.max(minSlideX, rawX)));
    }
  }

  function onPanEnd(_: PointerEvent, info: PanInfo) {
    setIsHolding(false);

    if (panLockedAxisRef.current !== "x" || !isDraggingRef.current) {
      panLockedAxisRef.current = null;

      return;
    }

    panLockedAxisRef.current = null;
    isDraggingRef.current = false;

    const width = getStageWidth();
    const origin = dragOriginSlideRef.current;
    const currentAnchor = anchorRef.current;
    const base = -(origin - currentAnchor) * width;
    const delta = trackX.get() - base;
    const vx = info.velocity.x;
    const threshold = width * SWIPE_COMMIT_RATIO;

    let target = origin;

    if (
      origin < lastSlide &&
      (delta < -threshold || (delta < -16 && vx < -SWIPE_COMMIT_VELOCITY))
    ) {
      target = origin + 1;
    } else if (origin > 0 && (delta > threshold || (delta > 16 && vx > SWIPE_COMMIT_VELOCITY))) {
      target = origin - 1;
    }

    const targetX = -(target - currentAnchor) * width;

    if (target !== slide) {
      progress.jump(0);
      setSlide(target);
    }

    setExtraMounted(
      Array.from(new Set([origin, target, ...getIndicesInViewport(width, currentAnchor)])),
    );

    trackAnimRef.current = animate(trackX, targetX, {
      type: "spring",
      stiffness: 380,
      damping: 38,
      velocity: vx,
      restDelta: 0.5,
      restSpeed: 5,
      onComplete: () => settleAt(target),
    });
  }

  const visibleIndices = hasActivity
    ? Array.from(
        new Set([slide, ...extraMounted.map((index) => clampSlide(index, lastSlide))]),
      ).sort((a, b) => a - b)
    : [];

  const partyLabel = [partyInfo.symbol, partyInfo.name].join(" ");
  const year = wrapped.year;
  const slideTotal = String(cards.length).padStart(2, "0");
  const slideIds = cards.map((item) => item.slideId);
  const hideChrome = isHolding && !isDragging;

  return (
    <div
      className="relative h-[100dvh] overflow-hidden"
      style={{ backgroundColor: ink, color: paper }}
    >
      <DesktopBackdrop palette={palette} slideKey={slide} />

      <div className="relative flex h-full items-center justify-center sm:gap-6 sm:p-6">
        {hasActivity ? (
          <IconButton
            icon="lucide.chevron-left"
            aria-label={t`Previous slide`}
            className={cn(WRAPPED_PILL.paper, "relative z-10 hidden size-12 shrink-0 sm:flex")}
            isDisabled={slide === 0}
            onPress={() => goTo(slide - 1)}
          />
        ) : null}

        <section
          ref={stageRef}
          aria-roledescription={t({
            comment: "Accessible role description for the Wrapped story",
            message: "story",
          })}
          aria-label={t`${partyLabel} · ${year} Wrapped`}
          className={cn(
            "relative isolate h-full w-full overflow-hidden select-none [container-type:size]",
            "sm:aspect-[9/16] sm:h-[min(100%,58rem)] sm:w-auto sm:max-w-[430px] sm:rounded-[2rem]",
            "sm:ring-2 sm:ring-white/15",
          )}
          style={{ backgroundColor: palette.canvas, color: palette.text }}
        >
          {hasActivity ? null : (
            <WrappedEmptyState palette={palette} partyName={party.name} year={year} />
          )}

          {/* Single GPU-composited horizontal track: opaque poster cards sit edge-to-edge at exact 100% widths. */}
          <m.div
            className={cn(
              "absolute inset-0 touch-pan-y",
              hasActivity ? "cursor-pointer" : "hidden",
            )}
            onPanStart={onPanStart}
            onPan={onPan}
            onPanEnd={onPanEnd}
            onTapStart={onTapStart}
            onTap={onTap}
            onTapCancel={() => setIsHolding(false)}
          >
            <m.div ref={trackRef} className="relative size-full" style={{ x: trackX }}>
              {visibleIndices.map((index) => {
                const slotCard = cards[index];
                const slotSlideId = slotCard.slideId;
                const SlotSlide = WRAPPED_SLIDE_COMPONENTS[slotSlideId];
                const slotNumber = String(index + 1).padStart(2, "0");

                return (
                  <article
                    key={slotSlideId}
                    aria-hidden={index !== slide || undefined}
                    aria-roledescription={t({
                      comment: "Accessible role description for one Wrapped slide",
                      message: "slide",
                    })}
                    aria-label={t`${slotNumber} of ${slideTotal}`}
                    className="absolute inset-y-0 w-full"
                    style={{ left: `${(index - anchor) * 100}%` }}
                  >
                    {/* Crisp 3px ink seam between adjacent posters: sits outside the viewport when settled. */}
                    {index > 0 ? (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 -left-[3px] z-20 w-[3px]"
                        style={{ backgroundColor: ink }}
                      />
                    ) : null}

                    <div
                      className="pt-safe-offset-20 pb-safe relative size-full overflow-hidden"
                      style={{
                        backgroundColor: slotCard.palette.canvas,
                        color: slotCard.palette.text,
                      }}
                    >
                      <SlotSlide
                        wrapped={wrapped}
                        card={slotCard}
                        format={format}
                        party={{ ...party, symbol: partyInfo.symbol }}
                        onReplay={replay}
                        onShare={openShare}
                      />
                    </div>
                  </article>
                );
              })}
            </m.div>
          </m.div>

          {/* Single static grain overlay mounted once above the track, never inside moving layers. */}
          <PaperGrain />

          <m.div
            className="pointer-events-none absolute inset-x-0 top-0 z-10"
            animate={{ opacity: hideChrome ? 0 : 1 }}
            transition={{ duration: 0.2, delay: hideChrome ? 0.3 : 0 }}
          >
            <div className="pt-safe pointer-events-auto px-3">
              {hasActivity ? (
                <StoryProgress
                  slideIds={slideIds}
                  slide={slide}
                  progress={progress}
                  chrome={chrome}
                />
              ) : null}
              <div className="mt-2.5 flex items-center gap-2 pl-1">
                <div
                  className="flex min-w-0 items-center gap-1.5 rounded-full border-2 py-0.5 pr-3.5 pl-0.5 shadow-[2px_2px_0_#111111]"
                  style={{ backgroundColor: paper, borderColor: ink, color: ink }}
                >
                  <span
                    className="flex size-7 shrink-0 items-center justify-center rounded-full text-sm"
                    style={{ backgroundColor: lime }}
                    aria-hidden="true"
                  >
                    {partyInfo.symbol}
                  </span>
                  <span className="truncate text-sm leading-tight font-extrabold">
                    {party.name}
                  </span>
                </div>
                <div className="flex-1" />
                {hasActivity ? (
                  <IconButton
                    icon={isUserPaused ? "lucide.play" : "lucide.pause"}
                    aria-label={isUserPaused ? t`Play` : t`Pause`}
                    aria-pressed={isUserPaused}
                    className={cn("shrink-0", CHROME_BUTTON)}
                    onPress={() => setIsUserPaused((paused) => !paused)}
                  />
                ) : null}
                <IconButton
                  icon="lucide.x"
                  aria-label={t`Close`}
                  className={cn("shrink-0", CHROME_BUTTON)}
                  onPress={goBack}
                />
              </div>
            </div>
          </m.div>

          {hasActivity && slide < lastSlide ? (
            <m.div
              className="pointer-events-none absolute inset-x-0 bottom-0 z-10"
              animate={{ opacity: hideChrome ? 0 : 1 }}
              transition={{ duration: 0.2, delay: hideChrome ? 0.3 : 0 }}
            >
              <div className="pb-safe pointer-events-auto flex items-center justify-center px-5 pt-3">
                <Button
                  color="transparent"
                  className={cn(
                    "w-auto shrink-0 gap-2 px-6",
                    palette.scheme === "light" ? WRAPPED_PILL.ink : WRAPPED_PILL.paper,
                  )}
                  onPress={openShare}
                >
                  <Icon icon="lucide.share" width={18} height={18} />
                  <Trans>Share</Trans>
                </Button>
              </div>
              <div className="h-4" />
            </m.div>
          ) : null}
        </section>

        {hasActivity ? (
          <IconButton
            icon="lucide.chevron-right"
            aria-label={t`Next slide`}
            className={cn(WRAPPED_PILL.paper, "relative z-10 hidden size-12 shrink-0 sm:flex")}
            isDisabled={slide === lastSlide}
            onPress={() => goTo(slide + 1)}
          />
        ) : null}
      </div>

      <WrappedShareSheet
        wrapped={wrapped}
        card={shareCard}
        format={format}
        party={{ ...party, symbol: partyInfo.symbol }}
        fileName={getWrappedShareFileName(party.name, shareCard?.slideId ?? slideId, year)}
        isOpen={isShareOpen}
        onOpenChange={setIsShareOpen}
        shareCache={shareCache}
      />
    </div>
  );
}

/** Outlined progress pills; the active one fills with a transform so it never touches layout. */
function StoryProgress({
  slideIds,
  slide,
  progress,
  chrome,
}: {
  slideIds: readonly WrappedSlideId[];
  slide: number;
  progress: MotionValue<number>;
  chrome: string;
}) {
  return (
    <div className="flex gap-1 px-1 pt-2" aria-hidden="true">
      {slideIds.map((id, index) => (
        <div
          key={id}
          className="h-[7px] flex-1 overflow-hidden rounded-full border-[1.5px]"
          style={{ borderColor: chrome }}
        >
          <m.div
            className="h-full w-full origin-left"
            style={{
              backgroundColor: chrome,
              scaleX: index === slide ? progress : index < slide ? 1 : 0,
            }}
          />
        </div>
      ))}
    </div>
  );
}

/** Pop-art corner accents around the phone stage on larger screens, inked per slide. */
function DesktopBackdrop({ palette, slideKey }: { palette: WrappedPalette; slideKey: number }) {
  return (
    <div aria-hidden="true" className="absolute inset-0 hidden sm:block">
      <AnimatePresence initial={false}>
        <m.div
          key={slideKey}
          className="absolute inset-0"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.6, ease: "easeOut" }}
        >
          <SpinBurst
            color={palette.scheme === "light" ? palette.canvas : palette.accent}
            points={14}
            spin={80}
            shadow
            className="-top-24 -left-24 size-96"
          />
          <Halftone
            color={palette.secondary === ink ? paper : palette.secondary}
            origin="100% 100%"
            dot={14}
            className="right-0 bottom-0 h-2/3 w-1/2"
          />
          <SpinBurst
            color={palette.tertiary === ink ? pink : palette.tertiary}
            points={10}
            spin={60}
            direction={-1}
            className="-right-16 -bottom-16 size-72"
          />
        </m.div>
      </AnimatePresence>
    </div>
  );
}

function WrappedEmptyState({
  palette,
  partyName,
  year,
}: {
  palette: WrappedPalette;
  partyName: string;
  year: number;
}) {
  const goBack = useBackNavigation();

  return (
    <>
      <PosterLayer>
        <Squiggle
          color={vermilion}
          thickness={16}
          className="top-[62%] -left-[12%] h-16 w-[124%] -rotate-6"
        />
        <SpinBurst color={pink} points={12} className="-right-10 bottom-[10%] size-40" />
        <SpinBurst color={cobalt} points={16} className="bottom-[22%] -left-10 size-28" />
      </PosterLayer>
      <div className="pt-safe-offset-24 pb-safe absolute inset-0 flex flex-col px-6">
        <Eyebrow color={palette.eyebrow}>
          <Trans>{year} Wrapped</Trans>
        </Eyebrow>
        <PosterHeadline palette={palette} color={lime} className="mt-3">
          <Trans>Your {year} story starts with one expense</Trans>
        </PosterHeadline>
        <Reveal delay={0.25} className="mt-5">
          <p className="text-base font-semibold" style={{ color: paper }}>
            <Trans>
              Nothing has been logged in {partyName} this year yet. Add expenses and come back to
              replay the highlights.
            </Trans>
          </p>
        </Reveal>
        <Reveal delay={0.4} className="mt-8">
          <Button
            color="transparent"
            className={cn("w-auto gap-2 px-5", WRAPPED_PILL.paper)}
            onPress={goBack}
          >
            <Icon icon="lucide.arrow-left" width={18} height={18} />
            <Trans>Back to the group</Trans>
          </Button>
        </Reveal>
      </div>
    </>
  );
}
