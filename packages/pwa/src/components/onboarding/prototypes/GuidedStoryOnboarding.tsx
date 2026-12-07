import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { Button } from "@trizum/ui/Button";
import { ButtonLink } from "@trizum/ui/ButtonLink";
import { CardButton } from "@trizum/ui/CardButton";
import { Icon, type IconProps } from "@trizum/ui/Icon";
import { IconButton } from "@trizum/ui/IconButton";
import { cn } from "@trizum/ui/utils";
import { m, useReducedMotion, type PanInfo } from "motion/react";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { OnboardingJoinStep } from "#src/components/onboarding/OnboardingJoinStep.tsx";
import { OnboardingPartySignIn } from "#src/components/onboarding/OnboardingPartySignIn.tsx";
import { PartyCreationComposer } from "#src/components/PartyCreationComposer.tsx";
import {
  BackStepButton,
  DemoAvatar,
  DemoExpenseRow,
  DemoSymbol,
  StepHeading,
  StepTitle,
  SyncPill,
  StepTransition,
  Wordmark,
  YouBadge,
} from "./OnboardingChrome.tsx";
import {
  DEMO_PEOPLE,
  JOIN_STEP,
  parseStep,
  SIGN_IN_STEP,
  stepSpring,
  useDemoMoney,
  useStepDirection,
  type OnboardingPrototypeProps,
  type StepDirection,
} from "./onboardingShared.ts";

const STAGES = ["story", "choose", "create", JOIN_STEP, SIGN_IN_STEP] as const;

/** Each stage's place in the flow; joining and creating are alternatives at the same depth. */
const STAGE_POSITIONS: Record<(typeof STAGES)[number], number> = {
  story: 0,
  choose: 1,
  create: 2,
  join: 2,
  signin: 3,
};

const SLIDE_COUNT = 3;

/** How far, or how fast, a swipe must travel to change slides. */
const SWIPE_DISTANCE = 64;
const SWIPE_VELOCITY = 400;

/**
 * Onboarding as a short story: three animated feature slides, then a choice between
 * creating and joining a party, then an optional sign-in.
 */
export function GuidedStoryOnboarding({
  scanner,
  step,
  partyId,
  onStepChange,
  onStepBack,
  onPartyCreated,
  onFinishToParty,
  onCloudDataActivated,
  onJoinPartyId,
  onSkipToHome,
  onSignInExistingAccount,
  buildSignInReturnTo,
}: OnboardingPrototypeProps) {
  const parsedStage = parseStep(step, STAGES);
  // The sign-in step needs its party; without one, the story starts over.
  const stage = parsedStage === SIGN_IN_STEP && !partyId ? STAGES[0] : parsedStage;
  const direction = useStepDirection(STAGE_POSITIONS[stage]);

  return (
    <div className="relative flex flex-1 flex-col">
      <StepTransition stepKey={stage} direction={direction} className="flex flex-1 flex-col">
        {stage === "story" ? (
          <StoryStage
            onSkip={onSkipToHome}
            onSignIn={onSignInExistingAccount}
            onDone={() => onStepChange("choose")}
          />
        ) : stage === "choose" ? (
          <ChooseStage
            onBack={() => onStepBack("story")}
            onCreate={() => onStepChange("create")}
            onJoin={() => onStepChange(JOIN_STEP)}
            onSkip={onSkipToHome}
          />
        ) : stage === "create" ? (
          <FlowStage onBack={() => onStepBack("choose")}>
            <StepHeading
              title={<Trans>Set up your party</Trans>}
              subtitle={<Trans>Give it a name. Everything else is optional.</Trans>}
            />
            <PartyCreationComposer
              compact
              autoFocusName
              onCreated={(result) => {
                // The next screen offers sign-in, so say plainly that the party exists already.
                toast.success(t`Party created`);
                onPartyCreated(result);
              }}
            />
          </FlowStage>
        ) : stage === JOIN_STEP ? (
          <FlowStage onBack={() => onStepBack("choose")}>
            <StepHeading
              title={<Trans>Join a party</Trans>}
              subtitle={<Trans>Scan the QR code or paste the link someone shared with you.</Trans>}
            />
            <OnboardingJoinStep
              scanner={scanner}
              onJoinedPartyId={onJoinPartyId}
              footerHint={<Trans>No invite yet? Ask whoever created the party to share it.</Trans>}
            />
          </FlowStage>
        ) : partyId ? (
          <FlowStage>
            <Suspense fallback={null}>
              <OnboardingPartySignIn
                partyId={partyId}
                returnTo={buildSignInReturnTo(partyId)}
                onContinueWithoutAccount={() => onFinishToParty(partyId)}
                onSignedInComplete={() => onFinishToParty(partyId)}
                onCloudDataActivated={() => onCloudDataActivated(partyId)}
              />
            </Suspense>
          </FlowStage>
        ) : null}
      </StepTransition>
    </div>
  );
}

function FlowStage({ onBack, children }: { onBack?: () => void; children: ReactNode }) {
  return (
    <div className="pb-safe-offset-4 container flex flex-1 flex-col gap-5 px-4">
      <div className="-ml-2 flex h-14 items-center">
        {onBack ? <BackStepButton onPress={onBack} /> : null}
      </div>
      {children}
    </div>
  );
}

function StoryStage({
  onSkip,
  onSignIn,
  onDone,
}: {
  onSkip: () => void;
  onSignIn: () => void;
  onDone: () => void;
}) {
  const shouldReduceMotion = useReducedMotion() ?? false;

  const [{ index, direction, hasChanged }, setSlide] = useState<{
    index: number;
    direction: StepDirection;
    hasChanged: boolean;
  }>({ index: 0, direction: 1, hasChanged: false });

  const isLast = index === SLIDE_COUNT - 1;

  function showSlide(next: number) {
    if (next < 0 || next >= SLIDE_COUNT || next === index) return;

    setSlide({ index: next, direction: next > index ? 1 : -1, hasChanged: true });
  }

  function onDragEnd(_event: PointerEvent | MouseEvent | TouchEvent, info: PanInfo) {
    if (info.offset.x < -SWIPE_DISTANCE || info.velocity.x < -SWIPE_VELOCITY) {
      showSlide(index + 1);
    } else if (info.offset.x > SWIPE_DISTANCE || info.velocity.x > SWIPE_VELOCITY) {
      showSlide(index - 1);
    }
  }

  const slides = [
    {
      title: t`Split any bill in seconds`,
      body: <Trans>Add what you paid and trizum works out everyone's share instantly.</Trans>,
      visual: <SplitStoryCard />,
    },
    {
      title: t`Works offline. Syncs live.`,
      body: (
        <Trans>Log expenses on a flight or off the grid. They sync the moment you're back.</Trans>
      ),
      visual: <OfflineStoryCard />,
    },
    {
      title: t`Any currency. Zero awkward math.`,
      body: (
        <Trans>Spend in yen, settle in euros, and pay back in as few transfers as possible.</Trans>
      ),
      visual: <CurrencyStoryCard />,
    },
  ];

  const slide = slides[index];
  const slideNumber = index + 1;
  const slideTitle = slide.title;

  return (
    <div className="container flex flex-1 flex-col px-4">
      <div className="flex h-14 items-center gap-3">
        <Wordmark />
        <div aria-hidden className="flex flex-1 gap-1.5">
          {slides.map((_, segment) => (
            <span
              key={segment}
              className="h-1 flex-1 overflow-hidden rounded-full bg-neutral-950/10 dark:bg-white/15"
            >
              <m.span
                className="bg-accent-500 dark:bg-accent-400 block h-full origin-left rounded-full"
                initial={false}
                animate={{ scaleX: segment <= index ? 1 : 0 }}
                transition={stepSpring}
              />
            </span>
          ))}
        </div>
        <Button
          color="transparent"
          size="sm"
          className="-mr-2 w-auto px-3 font-medium text-neutral-600 dark:text-neutral-400"
          onPress={onSkip}
        >
          <Trans>Skip</Trans>
        </Button>
      </div>

      <m.section
        aria-roledescription={t`carousel`}
        aria-label={t`What trizum does`}
        className="relative flex flex-1 touch-pan-y flex-col justify-center gap-6 py-4"
        // The slides follow the finger, or with reduced motion a swipe still changes slides
        // without anything moving with it.
        drag={shouldReduceMotion ? false : "x"}
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={0.18}
        dragSnapToOrigin
        onDragEnd={shouldReduceMotion ? undefined : onDragEnd}
        onPanEnd={shouldReduceMotion ? onDragEnd : undefined}
      >
        {/* Focus stays on Next, so the new slide is announced instead. */}
        <p aria-live="polite" className="sr-only">
          {hasChanged ? t`Slide ${slideNumber} of ${SLIDE_COUNT}: ${slideTitle}` : null}
        </p>

        <StepTransition
          stepKey={String(index)}
          direction={direction}
          focusHeading={false}
          className="flex flex-col"
        >
          <div className="flex flex-col gap-6">
            <div className="flex h-60 items-center justify-center [@media(max-height:700px)]:h-52">
              {slide.visual}
            </div>
            <div className="flex flex-col gap-2 text-center">
              <StepTitle className="text-[1.75rem]">{slide.title}</StepTitle>
              <p className="mx-auto max-w-sm text-base leading-snug text-pretty text-neutral-600 dark:text-neutral-400">
                {slide.body}
              </p>
            </div>
          </div>
        </StepTransition>

        <div className="flex justify-center">
          {slides.map((_, dot) => {
            const dotNumber = dot + 1;

            return (
              <Button
                key={dot}
                color="transparent"
                size="sm"
                aria-label={t`Show slide ${dotNumber}`}
                aria-current={dot === index ? "step" : undefined}
                // A full 44 × 44 touch target around a small dot.
                className="h-11 min-h-11 w-11 min-w-11 px-0"
                onPress={() => showSlide(dot)}
              >
                <span
                  className={cn(
                    "size-2 rounded-full transition-colors duration-200",
                    dot === index
                      ? "bg-neutral-950 dark:bg-neutral-50"
                      : "bg-neutral-950/20 dark:bg-white/25",
                  )}
                />
              </Button>
            );
          })}
        </div>
      </m.section>

      <div className="pb-safe-offset-4 flex flex-col gap-2 pt-2">
        <div className="flex gap-2">
          {index > 0 ? (
            <IconButton
              icon="lucide.arrow-left"
              aria-label={t`Previous`}
              color="neutral"
              className="h-14 w-14 shrink-0"
              onPress={() => showSlide(index - 1)}
            />
          ) : null}
          <Button
            color="accent"
            size="lg"
            className="font-semibold"
            onPress={() => (isLast ? onDone() : showSlide(index + 1))}
          >
            {isLast ? <Trans>Get started</Trans> : <Trans>Next</Trans>}
          </Button>
        </div>
        <Button
          color="transparent"
          className="font-medium text-neutral-600 dark:text-neutral-400"
          onPress={onSignIn}
        >
          <Trans>Already have an account? Sign in</Trans>
        </Button>
      </div>
    </div>
  );
}

function ChooseStage({
  onBack,
  onCreate,
  onJoin,
  onSkip,
}: {
  onBack: () => void;
  onCreate: () => void;
  onJoin: () => void;
  onSkip: () => void;
}) {
  return (
    <div className="pb-safe-offset-4 container flex flex-1 flex-col gap-5 px-4">
      <div className="-ml-2 flex h-14 items-center">
        <BackStepButton onPress={onBack} />
      </div>

      <StepHeading
        title={<Trans>How do you want to start?</Trans>}
        subtitle={<Trans>You can always do the other later.</Trans>}
      />

      <div className="flex flex-col gap-3">
        <ChoiceCard
          icon="lucide.list-plus"
          isPrimary
          title={<Trans>Start a new party</Trans>}
          description={<Trans>Trips, dinners, roommates — set up in seconds</Trans>}
          onPress={onCreate}
        />
        <ChoiceCard
          icon="lucide.scan-qr-code"
          title={<Trans>Join with a link or QR</Trans>}
          description={<Trans>Someone already invited you to a party</Trans>}
          onPress={onJoin}
        />
      </div>

      <div className="mt-auto flex flex-col gap-1">
        <ButtonLink
          href={{ to: "/migrate/tricount" }}
          className="gap-2 font-medium text-neutral-600 dark:text-neutral-400"
        >
          <Icon icon="lucide.import" width={18} height={18} />
          <Trans>Import from Tricount</Trans>
        </ButtonLink>
        <Button
          color="transparent"
          className="font-medium text-neutral-600 dark:text-neutral-400"
          onPress={onSkip}
        >
          <Trans>Skip to home</Trans>
        </Button>
      </div>
    </div>
  );
}

function ChoiceCard({
  icon,
  isPrimary = false,
  title,
  description,
  onPress,
}: {
  icon: IconProps["icon"];
  isPrimary?: boolean;
  title: ReactNode;
  description: ReactNode;
  onPress: () => void;
}) {
  return (
    <CardButton className="items-center gap-4 p-5" onPress={onPress}>
      <span
        className={cn(
          "flex size-12 shrink-0 items-center justify-center rounded-2xl",
          isPrimary
            ? "bg-accent-500 dark:bg-accent-400 text-white dark:text-neutral-950"
            : "bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200",
        )}
      >
        <Icon icon={icon} width={24} height={24} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-lg font-semibold">{title}</span>
        <span className="text-sm leading-snug text-neutral-600 dark:text-neutral-400">
          {description}
        </span>
      </span>
      <Icon
        icon="lucide.chevron-right"
        width={20}
        height={20}
        className="shrink-0 text-neutral-400 dark:text-neutral-500"
      />
    </CardButton>
  );
}

/** Slide 1: one dinner, split three ways, shares arriving one after another. */
function SplitStoryCard() {
  const formatMoney = useDemoMoney();
  const shouldReduceMotion = useReducedMotion() ?? false;
  const [payer] = DEMO_PEOPLE;

  return (
    <div aria-hidden className="surface flex w-full max-w-xs flex-col gap-3 rounded-3xl p-4">
      <div className="flex items-center gap-3">
        <DemoSymbol symbol="🍕" />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-semibold">{t`Tapas night`}</span>
          <span className="text-xs text-neutral-600 dark:text-neutral-400">
            {t`Paid by ${payer}`}
          </span>
        </div>
        <span className="font-semibold tabular-nums">{formatMoney(72)}</span>
      </div>

      <div className="flex flex-col gap-1.5 rounded-2xl bg-neutral-100 p-2 dark:bg-neutral-800">
        {DEMO_PEOPLE.map((person, position) => (
          <m.div
            key={person}
            className="flex items-center gap-2 rounded-xl px-1.5 py-1"
            initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...stepSpring, delay: 0.12 + position * 0.08 }}
          >
            <DemoAvatar name={person} className="size-7 bg-white dark:bg-neutral-700" />
            <span className="text-sm font-medium">{person}</span>
            {position === 0 ? <YouBadge /> : null}
            <span className="ml-auto text-sm font-semibold tabular-nums">{formatMoney(24)}</span>
          </m.div>
        ))}
      </div>
    </div>
  );
}

/** Slide 2: an expense saved offline, then synced to everyone's phones. */
function OfflineStoryCard() {
  const formatMoney = useDemoMoney();
  const shouldReduceMotion = useReducedMotion() ?? false;
  const [isFlippedToSynced, setIsSynced] = useState(false);
  // With reduced motion nothing flips on its own: the card shows both states at once.
  const isSynced = shouldReduceMotion || isFlippedToSynced;

  useEffect(() => {
    if (shouldReduceMotion) return;

    const interval = window.setInterval(() => setIsSynced((synced) => !synced), 2200);

    return () => window.clearInterval(interval);
  }, [shouldReduceMotion]);

  return (
    <div aria-hidden className="surface flex w-full max-w-xs flex-col gap-3 rounded-3xl p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold">{t`Flight to Tokyo`}</span>
        {shouldReduceMotion ? null : <SyncPill status={isSynced ? "synced" : "offline"} />}
      </div>

      {shouldReduceMotion ? (
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          <SyncPill status="offline" />
          <Icon
            icon="lucide.arrow-right"
            width={14}
            height={14}
            className="text-neutral-400 dark:text-neutral-500"
          />
          <SyncPill status="synced" />
        </div>
      ) : null}

      <div className="flex flex-col gap-2">
        <DemoExpenseRow symbol="🚕" title={t`Airport taxi`} amount={formatMoney(28)} />
        <DemoExpenseRow symbol="☕" title={t`Coffees`} amount={formatMoney(9.4)} />
      </div>

      <div className="flex items-center justify-center gap-2 pt-1">
        {DEMO_PEOPLE.map((person, position) => (
          <m.span
            key={person}
            className="flex h-9 w-6 items-center justify-center rounded-md bg-neutral-100 dark:bg-neutral-800"
            animate={{ opacity: isSynced || position === 0 ? 1 : 0.4 }}
            transition={{ ...stepSpring, delay: isSynced ? position * 0.08 : 0 }}
          >
            <Icon
              icon="lucide.smartphone"
              width={14}
              height={14}
              className="text-neutral-600 dark:text-neutral-300"
            />
          </m.span>
        ))}
      </div>
    </div>
  );
}

/** Slide 3: a foreign expense converted, then debts reduced to one transfer. */
function CurrencyStoryCard() {
  const formatMoney = useDemoMoney();
  const shouldReduceMotion = useReducedMotion() ?? false;

  return (
    <div aria-hidden className="surface flex w-full max-w-xs flex-col gap-3 rounded-3xl p-4">
      <div className="flex items-center gap-3">
        <DemoSymbol symbol="🍜" />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-semibold">{t`Ramen in Kyoto`}</span>
          <span className="flex items-center gap-1 text-xs text-neutral-600 tabular-nums dark:text-neutral-400">
            {formatMoney(4800, "JPY")}
            <Icon icon="lucide.arrow-right" width={12} height={12} />
            {formatMoney(29.5)}
          </span>
        </div>
      </div>

      <m.div
        className="flex flex-col gap-2 rounded-2xl bg-neutral-100 p-3 dark:bg-neutral-800"
        initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ ...stepSpring, delay: 0.2 }}
      >
        <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
          {t`Settle up · 1 transfer`}
        </span>
        <div className="flex items-center gap-2">
          <DemoAvatar name={DEMO_PEOPLE[2]} className="size-7 bg-white dark:bg-neutral-700" />
          <Icon
            icon="lucide.arrow-right"
            width={14}
            height={14}
            className="text-neutral-400 dark:text-neutral-500"
          />
          <DemoAvatar name={DEMO_PEOPLE[0]} className="size-7 bg-white dark:bg-neutral-700" />
          <span className="truncate text-sm font-medium">
            {DEMO_PEOPLE[2]} → {DEMO_PEOPLE[0]}
          </span>
          <span className="ml-auto text-sm font-semibold tabular-nums">{formatMoney(24)}</span>
        </div>
      </m.div>
    </div>
  );
}
