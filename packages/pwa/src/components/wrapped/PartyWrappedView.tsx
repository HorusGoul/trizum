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

/** Horizontal travel, with a little velocity projection, that turns a drag into a swipe. */
const SWIPE_THRESHOLD = 70;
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

  const [{ index: slide, direction, hasNavigated }, setPosition] = useState({
    index: Math.min(Math.max(initialSlide, 0), LAST_SLIDE),
    direction: 1,
    hasNavigated: false,
  });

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
  const stageRef = useRef<HTMLDivElement>(null);
  const pressStartedAtRef = useRef(0);
  // Motion reports the release of a drag as a tap too; a swipe must not also navigate.
  const didDragRef = useRef(false);

  const hasActivity = wrapped.hasActivity;
  const isPaused = isUserPaused || isHolding || isShareOpen || isDocumentHidden || !hasActivity;
  const card = cards[slide];
  const palette = hasActivity ? card.palette : WRAPPED_PALETTES.cover;
  const chrome = getWrappedChromeInk(palette);
  const slideId = WRAPPED_SLIDE_IDS[slide];
  const Slide = WRAPPED_SLIDE_COMPONENTS[slideId];

  function goTo(index: number) {
    const next = Math.min(Math.max(index, 0), LAST_SLIDE);

    // `jump` also stops the running fill, so it cannot overwrite the reset.
    progress.jump(0);

    if (next === slide) return;

    setPosition({ index: next, direction: next > slide ? 1 : -1, hasNavigated: true });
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

  function onDragEnd(_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) {
    setIsHolding(false);

    const travel = info.offset.x + info.velocity.x * 0.15;

    if (travel < -SWIPE_THRESHOLD) goTo(slide + 1);
    else if (travel > SWIPE_THRESHOLD) goTo(slide - 1);
  }

  const slideVariants = {
    enter: (dir: number) => ({
      opacity: 0,
      x: reduceMotion ? 0 : dir * 56,
      scale: reduceMotion ? 1 : 0.97,
    }),
    center: { opacity: 1, x: 0, scale: 1 },
    exit: (dir: number) => ({
      opacity: 0,
      x: reduceMotion ? 0 : dir * -56,
      scale: reduceMotion ? 1 : 0.97,
    }),
  };

  const partyLabel = [partyInfo.symbol, partyInfo.name].join(" ");
  const year = wrapped.year;
  const slideNumber = String(slide + 1).padStart(2, "0");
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
          style={{ color: palette.text }}
        >
          <StageBackground palette={palette} />
          <PaperGrain />

          {hasActivity ? null : (
            <WrappedEmptyState palette={palette} partyName={party.name} year={year} />
          )}

          <m.div
            className={cn(
              "absolute inset-0 touch-pan-y",
              hasActivity ? "cursor-pointer" : "hidden",
            )}
            drag={hasActivity ? "x" : false}
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.32}
            dragMomentum={false}
            onDragStart={() => {
              didDragRef.current = true;
              setIsHolding(true);
            }}
            onDragEnd={onDragEnd}
            onTapStart={onTapStart}
            onTap={onTap}
            onTapCancel={() => setIsHolding(false)}
          >
            <AnimatePresence custom={direction}>
              {hasActivity ? (
                <m.article
                  key={slideId}
                  aria-roledescription={t({
                    comment: "Accessible role description for one Wrapped slide",
                    message: "slide",
                  })}
                  aria-label={t`${slideNumber} of ${slideTotal}`}
                  className="pt-safe-offset-20 pb-safe absolute inset-0 z-[1]"
                  custom={direction}
                  variants={slideVariants}
                  initial={hasNavigated ? "enter" : "center"}
                  animate="center"
                  exit="exit"
                  transition={{ duration: 0.45, ease: WRAPPED_EASE_OUT }}
                >
                  <Slide
                    wrapped={wrapped}
                    card={card}
                    format={format}
                    party={{ ...party, symbol: partyInfo.symbol }}
                    onReplay={replay}
                    onShare={openShare}
                  />
                </m.article>
              ) : null}
            </AnimatePresence>
          </m.div>

          <m.div
            className="pointer-events-none absolute inset-x-0 top-0 z-10"
            animate={{ opacity: isHolding ? 0 : 1 }}
            transition={{ duration: 0.2, delay: isHolding ? 0.3 : 0 }}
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
              animate={{ opacity: isHolding ? 0 : 1 }}
              transition={{ duration: 0.2, delay: isHolding ? 0.3 : 0 }}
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

/** Ten outlined pills; the active one fills with a transform so it never touches layout. */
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

/** The slide's flat canvas ink, crossfaded so color changes never slide with the content. */
function StageBackground({ palette }: { palette: WrappedPalette }) {
  return (
    <m.div
      aria-hidden="true"
      className="absolute inset-0 -z-10"
      initial={false}
      animate={{ backgroundColor: palette.canvas }}
      transition={{ duration: 0.35, ease: "easeOut" }}
    />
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
          className="top-[62%] -left-6 h-16 w-[115%] -rotate-6"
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
