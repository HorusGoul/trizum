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
  useTransform,
  type AnimationPlaybackControls,
  type MotionValue,
  type PanInfo,
  type TapInfo,
} from "motion/react";
import { Suspense, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@trizum/ui/Button";
import { Icon } from "@trizum/ui/Icon";
import { IconButton } from "@trizum/ui/IconButton";
import { cn } from "@trizum/ui/utils";
import { useBackNavigation } from "#src/hooks/useBackNavigation.ts";
import { useCurrentParticipant } from "#src/hooks/useCurrentParticipant.ts";
import { useCurrentParty } from "#src/hooks/useParty.ts";
import { useMultipleSuspenseDocument } from "#src/lib/automerge/suspense-hooks.ts";
import { calculatePartyWrapped, PARTY_WRAPPED_YEAR } from "#src/lib/partyWrapped.ts";
import {
  WRAPPED_INK,
  WRAPPED_PALETTES,
  WRAPPED_SLIDE_COUNT,
  WRAPPED_SLIDE_IDS,
  getWrappedChromeInk,
  getWrappedShareFileName,
  type WrappedPalette,
  type WrappedShareCard,
  type WrappedSlideId,
} from "#src/lib/wrappedShare.ts";
import { DEFAULT_PARTY_SYMBOL, type PartyExpenseChunk } from "#src/models/party.ts";
import { buildWrappedShareCards, createWrappedFormatters } from "./wrappedContent.ts";
import { WrappedShareSheet } from "./WrappedShareSheet.tsx";
import { WRAPPED_SLIDE_COMPONENTS } from "./wrappedSlideRegistry.ts";
import { WRAPPED_EASE_OUT } from "./wrappedMotion.ts";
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

/** Distance ratio or flick velocity (px/s) that commits a swipe to the next or previous slide. */
const SWIPE_COMMIT_RATIO = 0.22;
const SWIPE_COMMIT_VELOCITY = 450;

/** Parallax & depth ratios for the card resting behind the moving front poster card. */
const DECK_PARALLAX = 0.26;
const DECK_BACK_SCALE = 0.94;
const DECK_DIM_MAX = 0.26;

const LAST_SLIDE = WRAPPED_SLIDE_COUNT - 1;

interface PartyWrappedViewProps {
  initialSlide: number;
  startPaused: boolean;
}

export function PartyWrappedView(props: PartyWrappedViewProps) {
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

interface SlideTransitionMeta {
  direction: number;
  /** Drag commits leave the outgoing card already behind/offscreen, so exit unmounts at once. */
  instant: boolean;
}

function PartyWrappedContent({ initialSlide, startPaused }: PartyWrappedViewProps) {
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
    year: PARTY_WRAPPED_YEAR,
    now,
  });

  const format = createWrappedFormatters(i18n.locale, party.currency);
  const partyInfo = { name: party.name, symbol: party.symbol ?? DEFAULT_PARTY_SYMBOL };
  const cards = buildWrappedShareCards({ wrapped, party: partyInfo, format });

  const [{ index: slide, direction, hasNavigated, instantTransition }, setPosition] = useState({
    index: Math.min(Math.max(initialSlide, 0), LAST_SLIDE),
    direction: 1,
    hasNavigated: false,
    instantTransition: false,
  });

  /**
   * Non-zero only while the user is actively dragging or a drag release spring is settling:
   *  1 = dragging left toward `slide + 1`, -1 = dragging right toward `slide - 1`.
   */
  const [dragDir, setDragDir] = useState<-1 | 0 | 1>(0);
  const [dragStageWidth, setDragStageWidth] = useState(390);
  const [isUserPaused, setIsUserPaused] = useState(startPaused);
  const [isHolding, setIsHolding] = useState(false);
  const [shareCard, setShareCard] = useState<WrappedShareCard | null>(null);
  const [isShareOpen, setIsShareOpen] = useState(false);

  const isDocumentHidden = useSyncExternalStore(
    subscribeToVisibility,
    () => document.hidden,
    () => false,
  );

  const progress = useMotionValue(0);
  const dragX = useMotionValue(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const pressStartedAtRef = useRef(0);
  // Motion reports the release of a pan as a tap too; a swipe must not also tap-navigate.
  const didDragRef = useRef(false);
  const panLockedAxisRef = useRef<"x" | "y" | null>(null);
  const dragAnimRef = useRef<AnimationPlaybackControls | null>(null);

  const hasActivity = wrapped.hasActivity;
  const isDragging = dragDir !== 0;

  const isPaused =
    isUserPaused || isHolding || isDragging || isShareOpen || isDocumentHidden || !hasActivity;

  const card = cards[slide];
  const palette = hasActivity ? card.palette : WRAPPED_PALETTES.cover;
  const chrome = getWrappedChromeInk(palette);
  const slideId = WRAPPED_SLIDE_IDS[slide];

  const dragTargetIndex =
    dragDir === 1 && slide < LAST_SLIDE
      ? slide + 1
      : dragDir === -1 && slide > 0
        ? slide - 1
        : null;

  function stopDragAnimation() {
    dragAnimRef.current?.stop();
    dragAnimRef.current = null;
  }

  function goTo(index: number, { instant = false } = {}) {
    const next = Math.min(Math.max(index, 0), LAST_SLIDE);

    stopDragAnimation();
    dragX.jump(0);
    setDragDir(0);
    // `jump` also stops the running fill, so it cannot overwrite the reset.
    progress.jump(0);

    if (next === slide) return;

    setPosition({
      index: next,
      direction: next > slide ? 1 : -1,
      hasNavigated: true,
      instantTransition: instant,
    });
  }

  function openShare() {
    setShareCard(card);
    setIsShareOpen(true);
  }

  function replay() {
    setIsUserPaused(false);
    goTo(0);
  }

  const advance = useEffectEvent(() => {
    if (slide < LAST_SLIDE) goTo(slide + 1);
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

  useEffect(() => () => stopDragAnimation(), []);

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

    stopDragAnimation();
    panLockedAxisRef.current = null;
    const width = stageRef.current?.offsetWidth || 390;

    setDragStageWidth(width);
  }

  function onPan(_: PointerEvent, info: PanInfo) {
    if (!hasActivity) return;

    if (panLockedAxisRef.current === null) {
      if (Math.abs(info.offset.x) < 6 && Math.abs(info.offset.y) < 6) return;

      panLockedAxisRef.current = Math.abs(info.offset.x) >= Math.abs(info.offset.y) ? "x" : "y";
    }

    if (panLockedAxisRef.current !== "x") return;

    didDragRef.current = true;
    setIsHolding(true);

    const width = stageRef.current?.offsetWidth || dragStageWidth || 390;
    const raw = info.offset.x;

    if (raw < 0) {
      if (slide >= LAST_SLIDE) {
        if (dragDir !== 0) setDragDir(0);
        dragX.set(raw * 0.22);
      } else {
        if (dragDir !== 1) setDragDir(1);
        dragX.set(Math.max(-width, raw));
      }
    } else if (raw > 0) {
      if (slide <= 0) {
        if (dragDir !== 0) setDragDir(0);
        dragX.set(raw * 0.22);
      } else {
        if (dragDir !== -1) setDragDir(-1);
        dragX.set(Math.min(width, raw));
      }
    } else {
      dragX.set(0);
    }
  }

  function onPanEnd(_: PointerEvent, info: PanInfo) {
    setIsHolding(false);

    if (panLockedAxisRef.current !== "x") {
      panLockedAxisRef.current = null;

      return;
    }

    panLockedAxisRef.current = null;
    const width = stageRef.current?.offsetWidth || dragStageWidth || 390;
    const currentX = dragX.get();
    const vx = info.velocity.x;
    const threshold = width * SWIPE_COMMIT_RATIO;

    const commitForward =
      slide < LAST_SLIDE &&
      (currentX < -threshold || (currentX < -16 && vx < -SWIPE_COMMIT_VELOCITY));

    const commitBackward =
      slide > 0 && (currentX > threshold || (currentX > 16 && vx > SWIPE_COMMIT_VELOCITY));

    if (commitForward) {
      setDragDir(1);
      dragAnimRef.current = animate(dragX, -width, {
        type: "spring",
        stiffness: 380,
        damping: 38,
        velocity: vx,
        restDelta: 1,
        restSpeed: 10,
        onComplete: () => {
          dragAnimRef.current = null;
          goTo(slide + 1, { instant: true });
        },
      });

      return;
    }

    if (commitBackward) {
      setDragDir(-1);
      dragAnimRef.current = animate(dragX, width, {
        type: "spring",
        stiffness: 380,
        damping: 38,
        velocity: vx,
        restDelta: 1,
        restSpeed: 10,
        onComplete: () => {
          dragAnimRef.current = null;
          goTo(slide - 1, { instant: true });
        },
      });

      return;
    }

    // Snap back crisply to the current card.
    dragAnimRef.current = animate(dragX, 0, {
      type: "spring",
      stiffness: 520,
      damping: 42,
      velocity: vx,
      restDelta: 0.5,
      onComplete: () => {
        dragAnimRef.current = null;
        setDragDir(0);
      },
    });
  }

  const transitionMeta: SlideTransitionMeta = { direction, instant: instantTransition };

  // Build ordered visible deck slots: back card first (z-[1]), front card on top (z-[2]).
  const deckSlots: Array<{
    index: number;
    role: "active" | "front-enter" | "back-reveal";
  }> = [];

  if (hasActivity) {
    if (dragTargetIndex !== null && dragDir === -1) {
      deckSlots.push({ index: dragTargetIndex, role: "back-reveal" });
      deckSlots.push({ index: slide, role: "active" });
    } else if (dragTargetIndex !== null && dragDir === 1) {
      deckSlots.push({ index: slide, role: "active" });
      deckSlots.push({ index: dragTargetIndex, role: "front-enter" });
    } else {
      deckSlots.push({ index: slide, role: "active" });
    }
  }

  const partyLabel = [partyInfo.symbol, partyInfo.name].join(" ");
  const year = wrapped.year;
  const slideTotal = String(WRAPPED_SLIDE_COUNT).padStart(2, "0");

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
            <>
              <PaperGrain />
              <WrappedEmptyState palette={palette} partyName={party.name} year={year} />
            </>
          )}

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
            <AnimatePresence custom={transitionMeta} initial={false}>
              {deckSlots.map((slot) => {
                const slotSlideId = WRAPPED_SLIDE_IDS[slot.index];
                const slotCard = cards[slot.index];
                const SlotSlide = WRAPPED_SLIDE_COMPONENTS[slotSlideId];
                const slotNumber = String(slot.index + 1).padStart(2, "0");

                return (
                  <PosterDeckCard
                    key={slotSlideId}
                    slideNumber={slotNumber}
                    slideTotal={slideTotal}
                    palette={slotCard.palette}
                    role={slot.role}
                    dragDir={dragDir}
                    dragX={dragX}
                    stageWidth={dragStageWidth}
                    hasNavigated={hasNavigated}
                    transitionMeta={transitionMeta}
                    reduceMotion={Boolean(reduceMotion)}
                  >
                    <SlotSlide
                      wrapped={wrapped}
                      card={slotCard}
                      format={format}
                      party={{ ...party, symbol: partyInfo.symbol }}
                      onReplay={replay}
                      onShare={openShare}
                    />
                  </PosterDeckCard>
                );
              })}
            </AnimatePresence>
          </m.div>

          <m.div
            className="pointer-events-none absolute inset-x-0 top-0 z-10"
            animate={{ opacity: isHolding || isDragging ? 0 : 1 }}
            transition={{ duration: 0.2, delay: isHolding && !isDragging ? 0.3 : 0 }}
          >
            <div className="pt-safe pointer-events-auto px-3">
              {hasActivity ? (
                <StoryProgress slide={slide} progress={progress} chrome={chrome} />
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

          {hasActivity && slide < LAST_SLIDE ? (
            <m.div
              className="pointer-events-none absolute inset-x-0 bottom-0 z-10"
              animate={{ opacity: isHolding || isDragging ? 0 : 1 }}
              transition={{ duration: 0.2, delay: isHolding && !isDragging ? 0.3 : 0 }}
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
            isDisabled={slide === LAST_SLIDE}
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
      />
    </div>
  );
}

/**
 * One full-bleed opaque poster card inside the Wrapped deck.
 *
 * Each card owns its canvas color and grain, so dragging or transitioning slides an entire
 * printed poster sheet rather than slicing shapes across a mismatched backdrop:
 * - Forward: new poster glides in from the right edge over a receding, dimmed previous poster.
 * - Backward: top poster peels off to the right, revealing the previous poster rising from depth.
 * - Drag: tracks the finger 1:1 with the exact same deck geometry and hands off seamlessly on release.
 */
function PosterDeckCard({
  children,
  slideNumber,
  slideTotal,
  palette,
  role,
  dragDir,
  dragX,
  stageWidth,
  hasNavigated,
  transitionMeta,
  reduceMotion,
}: {
  children: React.ReactNode;
  slideNumber: string;
  slideTotal: string;
  palette: WrappedPalette;
  role: "active" | "front-enter" | "back-reveal";
  dragDir: -1 | 0 | 1;
  dragX: MotionValue<number>;
  stageWidth: number;
  hasNavigated: boolean;
  transitionMeta: SlideTransitionMeta;
  reduceMotion: boolean;
}) {
  const width = Math.max(1, stageWidth);
  const isFrontDuringDrag = role === "front-enter" || (role === "active" && dragDir === -1);
  const isBackDuringDrag = role === "back-reveal" || (role === "active" && dragDir === 1);

  // Inner drag motion: identity when idle (`dragDir === 0`), 1:1 finger tracking while dragging.
  const innerX = useTransform(dragX, (latest) => {
    if (reduceMotion) return 0;

    if (role === "front-enter") return width + latest;

    if (role === "back-reveal") return -width * DECK_PARALLAX + latest * DECK_PARALLAX;

    // Active card
    if (dragDir === 1) return latest * DECK_PARALLAX;

    return latest;
  });

  const innerScale = useTransform(dragX, (latest) => {
    if (reduceMotion) return 1;

    if (role === "back-reveal") {
      const progress = Math.min(1, Math.max(0, latest / width));

      return DECK_BACK_SCALE + progress * (1 - DECK_BACK_SCALE);
    }

    if (role === "active" && dragDir === 1) {
      const progress = Math.min(1, Math.max(0, -latest / width));

      return 1 - progress * (1 - DECK_BACK_SCALE);
    }

    return 1;
  });

  const dragDimOpacity = useTransform(dragX, (latest) => {
    if (reduceMotion) return 0;

    if (role === "back-reveal") {
      const progress = Math.min(1, Math.max(0, latest / width));

      return (1 - progress) * DECK_DIM_MAX;
    }

    if (role === "active" && dragDir === 1) {
      const progress = Math.min(1, Math.max(0, -latest / width));

      return progress * DECK_DIM_MAX;
    }

    return 0;
  });

  const deckVariants = {
    enter: ({ direction, instant }: SlideTransitionMeta) => {
      if (instant) {
        return { x: "0%", scale: 1, opacity: 1, zIndex: 2 };
      }

      if (reduceMotion) {
        return { opacity: 0, x: "0%", scale: 1, zIndex: 2 };
      }

      return direction > 0
        ? { x: "100%", scale: 1, opacity: 1, zIndex: 2 }
        : { x: `${-DECK_PARALLAX * 100}%`, scale: DECK_BACK_SCALE, opacity: 1, zIndex: 1 };
    },
    center: {
      x: "0%",
      scale: 1,
      opacity: 1,
      zIndex: isFrontDuringDrag ? 2 : isBackDuringDrag ? 1 : 2,
      transition: {
        duration: transitionMeta.instant ? 0 : reduceMotion ? 0.2 : 0.42,
        ease: WRAPPED_EASE_OUT,
      },
    },
    exit: ({ direction, instant }: SlideTransitionMeta) => {
      if (instant) {
        return { opacity: 0, zIndex: 0, transition: { duration: 0 } };
      }

      if (reduceMotion) {
        return { opacity: 0, zIndex: 1, transition: { duration: 0.2, ease: "easeOut" as const } };
      }

      return direction > 0
        ? {
            x: `${-DECK_PARALLAX * 100}%`,
            scale: DECK_BACK_SCALE,
            opacity: 1,
            zIndex: 1,
            transition: { duration: 0.42, ease: WRAPPED_EASE_OUT },
          }
        : {
            x: "100%",
            scale: 1,
            opacity: 1,
            zIndex: 3,
            transition: { duration: 0.38, ease: WRAPPED_EASE_OUT },
          };
    },
  };

  const exitScrimVariants = {
    enter: ({ direction, instant }: SlideTransitionMeta) => ({
      opacity: !instant && !reduceMotion && direction < 0 ? DECK_DIM_MAX : 0,
    }),
    center: {
      opacity: 0,
      transition: {
        duration: transitionMeta.instant ? 0 : reduceMotion ? 0 : 0.42,
        ease: WRAPPED_EASE_OUT,
      },
    },
    exit: ({ direction, instant }: SlideTransitionMeta) => ({
      opacity: !instant && !reduceMotion && direction > 0 ? DECK_DIM_MAX : 0,
      transition: {
        duration: instant ? 0 : reduceMotion ? 0 : 0.42,
        ease: WRAPPED_EASE_OUT,
      },
    }),
  };

  // Neighbor cards introduced mid-drag must start settled at their outer wrapper so `innerX` owns position.
  const shouldAnimateEnter = role === "active" && hasNavigated && !transitionMeta.instant;

  return (
    <m.article
      aria-roledescription={t({
        comment: "Accessible role description for one Wrapped slide",
        message: "slide",
      })}
      aria-label={t`${slideNumber} of ${slideTotal}`}
      className="absolute inset-0"
      custom={transitionMeta}
      variants={deckVariants}
      initial={shouldAnimateEnter ? "enter" : false}
      animate="center"
      exit="exit"
      style={{
        zIndex: isFrontDuringDrag ? 3 : isBackDuringDrag ? 1 : undefined,
      }}
    >
      <m.div
        className="relative size-full shadow-[-10px_0_28px_rgba(17,17,17,0.34)]"
        style={{
          x: innerX,
          scale: innerScale,
        }}
      >
        {/* Crisp printed leading edge: hidden outside stage at x=0, visible the instant a card slides. */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 -left-[3px] z-20 w-[3px]"
          style={{ backgroundColor: ink }}
        />

        <div
          className="pt-safe-offset-20 pb-safe relative size-full overflow-hidden"
          style={{
            backgroundColor: palette.canvas,
            color: palette.text,
          }}
        >
          <PaperGrain />
          {children}

          {/* Depth scrim for the card receding behind the sliding poster (tap/auto transitions). */}
          <m.div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-20"
            style={{ backgroundColor: ink }}
            custom={transitionMeta}
            variants={exitScrimVariants}
          />

          {/* Depth scrim during interactive drag (1:1 linked to dragX). */}
          {isBackDuringDrag ? (
            <m.div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-20"
              style={{ backgroundColor: ink, opacity: dragDimOpacity }}
            />
          ) : null}
        </div>
      </m.div>
    </m.article>
  );
}

/** Outlined progress pills; the active one fills with a transform so it never touches layout. */
function StoryProgress({
  slide,
  progress,
  chrome,
}: {
  slide: number;
  progress: MotionValue<number>;
  chrome: string;
}) {
  return (
    <div className="flex gap-1 px-1 pt-2" aria-hidden="true">
      {WRAPPED_SLIDE_IDS.map((id, index) => (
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
