import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { Button } from "@trizum/ui/Button";
import { ButtonLink } from "@trizum/ui/ButtonLink";
import { Icon } from "@trizum/ui/Icon";
import { cn } from "@trizum/ui/utils";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import { Suspense, useEffect, useId, useState, type ReactNode } from "react";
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
  StepTransition,
  SyncPill,
  Wordmark,
} from "./OnboardingChrome.tsx";
import {
  DEMO_PEOPLE,
  JOIN_STEP,
  parseStep,
  SIGN_IN_STEP,
  stepSpring,
  toggleSpring,
  useDemoMoney,
  useStepDirection,
  type DemoSyncStatus,
  type OnboardingPrototypeProps,
} from "./onboardingShared.ts";

const STAGES = ["playground", "create", JOIN_STEP, SIGN_IN_STEP] as const;

/** Each stage's place in the flow; joining and creating are alternatives at the same depth. */
const STAGE_POSITIONS: Record<(typeof STAGES)[number], number> = {
  playground: 0,
  create: 1,
  join: 1,
  signin: 2,
};

type DemoMode = "split" | "offline" | "settle";

/** How long the demo pretends to sync after reconnecting. */
const DEMO_SYNC_DELAY_MS = 900;

/**
 * Onboarding as a playground: a live example party the user can poke at before
 * making their own.
 */
export function InteractiveSandboxOnboarding({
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
  // The sign-in step needs its party; without one, the playground starts over.
  const stage = parsedStage === SIGN_IN_STEP && !partyId ? STAGES[0] : parsedStage;
  const direction = useStepDirection(STAGE_POSITIONS[stage]);

  return (
    <div className="relative flex flex-1 flex-col">
      <StepTransition stepKey={stage} direction={direction} className="flex flex-1 flex-col">
        {stage === "playground" ? (
          <PlaygroundStage
            onCreate={() => onStepChange("create")}
            onJoin={() => onStepChange(JOIN_STEP)}
            onSkip={onSkipToHome}
            onSignIn={onSignInExistingAccount}
          />
        ) : stage === "create" ? (
          <SandboxStage onBack={() => onStepBack("playground")}>
            <StepHeading
              title={<Trans>Set up your party</Trans>}
              subtitle={<Trans>Just like the example, only yours.</Trans>}
            />
            <PartyCreationComposer
              compact
              autoFocusName
              submitLabel={t`Create & continue`}
              onCreated={onPartyCreated}
            />
          </SandboxStage>
        ) : stage === JOIN_STEP ? (
          <SandboxStage onBack={() => onStepBack("playground")}>
            <StepHeading
              title={<Trans>Join a party</Trans>}
              subtitle={<Trans>Scan the QR code or paste the link someone shared with you.</Trans>}
            />
            <OnboardingJoinStep scanner={scanner} onJoinedPartyId={onJoinPartyId} />
          </SandboxStage>
        ) : partyId ? (
          <SandboxStage>
            <CloudLinkBadge />
            <Suspense fallback={null}>
              <OnboardingPartySignIn
                partyId={partyId}
                returnTo={buildSignInReturnTo(partyId)}
                continueLabel={<Trans>Skip for now</Trans>}
                onContinueWithoutAccount={() => onFinishToParty(partyId)}
                onSignedInComplete={() => onFinishToParty(partyId)}
                onCloudDataActivated={() => onCloudDataActivated(partyId)}
              />
            </Suspense>
          </SandboxStage>
        ) : null}
      </StepTransition>
    </div>
  );
}

function SandboxStage({ onBack, children }: { onBack?: () => void; children: ReactNode }) {
  return (
    <div className="pb-safe-offset-4 container flex flex-1 flex-col gap-5 px-4">
      <div className="-ml-2 flex h-14 items-center">
        {onBack ? <BackStepButton onPress={onBack} /> : null}
      </div>
      {children}
    </div>
  );
}

function CloudLinkBadge() {
  return (
    <div
      aria-hidden
      className="mx-auto flex items-center gap-2 text-xs font-semibold text-neutral-600 dark:text-neutral-400"
    >
      <span className="surface flex h-8 items-center gap-1.5 rounded-full px-3">
        <Icon icon="lucide.smartphone" width={13} height={13} />
        {t`This device`}
      </span>
      <Icon icon="lucide.arrow-left-right" width={14} height={14} />
      <span className="surface flex h-8 items-center gap-1.5 rounded-full px-3">
        <Icon icon="lucide.cloud" width={13} height={13} />
        {t`trizum cloud`}
      </span>
    </div>
  );
}

function PlaygroundStage({
  onCreate,
  onJoin,
  onSkip,
  onSignIn,
}: {
  onCreate: () => void;
  onJoin: () => void;
  onSkip: () => void;
  onSignIn: () => void;
}) {
  return (
    <div className="pb-safe-offset-4 container flex flex-1 flex-col px-4">
      <div className="flex h-14 items-center justify-between">
        <Wordmark />
        <Button color="neutral" size="sm" className="w-auto px-4 font-semibold" onPress={onSignIn}>
          <Trans>Sign in</Trans>
        </Button>
      </div>

      <div className="flex flex-1 flex-col justify-center gap-5 py-3 [@media(max-height:700px)]:gap-3 [@media(max-height:700px)]:py-1">
        <div className="flex flex-col gap-1.5 text-center">
          <StepTitle className="text-[1.75rem] [@media(max-height:700px)]:text-2xl">
            <Trans>Split expenses, effortlessly.</Trans>
          </StepTitle>
          <p className="text-base text-neutral-600 dark:text-neutral-400">
            <Trans>Tap below to see how trizum works.</Trans>
          </p>
        </div>

        <LiveDemoCard />
      </div>

      <div className="flex flex-col gap-2 pt-2">
        <Button color="accent" size="lg" className="font-semibold" onPress={onCreate}>
          <Trans>Create a party</Trans>
        </Button>
        <Button color="neutral" size="lg" className="font-semibold" onPress={onJoin}>
          <Trans>Join a party</Trans>
        </Button>
        <div className="flex items-center justify-center gap-1">
          <ButtonLink
            href={{ to: "/migrate/tricount" }}
            size="sm"
            className="w-auto px-3 font-medium text-neutral-600 dark:text-neutral-400"
          >
            <Trans>Import from Tricount</Trans>
          </ButtonLink>
          <span aria-hidden className="text-neutral-400 dark:text-neutral-500">
            ·
          </span>
          <Button
            color="transparent"
            size="sm"
            className="w-auto px-3 font-medium text-neutral-600 dark:text-neutral-400"
            onPress={onSkip}
          >
            <Trans>Skip</Trans>
          </Button>
        </div>
      </div>
    </div>
  );
}

/** An example party with three things to try: splitting, going offline, and settling up. */
function LiveDemoCard() {
  const [mode, setMode] = useState<DemoMode>("split");
  const [isCustomSplit, setIsCustomSplit] = useState(false);
  const [syncStatus, setSyncStatus] = useState<DemoSyncStatus>("synced");
  const [isSettled, setIsSettled] = useState(false);

  useEffect(() => {
    if (syncStatus !== "syncing") return;

    const timeout = window.setTimeout(() => setSyncStatus("synced"), DEMO_SYNC_DELAY_MS);

    return () => window.clearTimeout(timeout);
  }, [syncStatus]);

  const status =
    mode === "split"
      ? t`3 people`
      : mode === "offline"
        ? syncStatus === "offline"
          ? t`Offline`
          : t`Online`
        : isSettled
          ? t`All even`
          : t`1 transfer`;

  return (
    <section
      aria-label={t`Example party`}
      className="surface flex flex-col gap-4 rounded-3xl p-4 [@media(max-height:700px)]:gap-3"
    >
      <div className="flex items-center gap-3">
        <DemoSymbol symbol="🏝️" />
        <span className="flex-1 truncate font-semibold">{t`Lisbon Trip`}</span>
        <span
          aria-live="polite"
          className="rounded-full bg-neutral-100 px-2.5 py-1 text-xs font-semibold text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
        >
          {status}
        </span>
      </div>

      <SegmentedControl<DemoMode>
        label={t`Try a feature`}
        value={mode}
        onChange={setMode}
        options={[
          { value: "split", label: t`Split` },
          { value: "offline", label: t`Offline` },
          { value: "settle", label: t`Settle` },
        ]}
      />

      <div className="relative min-h-[11.5rem] [@media(max-height:700px)]:min-h-[10.5rem]">
        <AnimatePresence mode="popLayout" initial={false}>
          <m.div
            key={mode}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={stepSpring}
            className="flex flex-col gap-3"
          >
            {mode === "split" ? (
              <SplitDemo isCustom={isCustomSplit} onCustomChange={setIsCustomSplit} />
            ) : mode === "offline" ? (
              <OfflineDemo status={syncStatus} onStatusChange={setSyncStatus} />
            ) : (
              <SettleDemo isSettled={isSettled} onSettledChange={setIsSettled} />
            )}
          </m.div>
        </AnimatePresence>
      </div>
    </section>
  );
}

function SegmentedControl<Value extends string>({
  label,
  value,
  onChange,
  options,
  size = "md",
}: {
  label: string;
  value: Value;
  onChange: (value: Value) => void;
  options: { value: Value; label: string }[];
  size?: "sm" | "md";
}) {
  const indicatorId = useId();

  return (
    <fieldset
      aria-label={label}
      className={cn(
        "flex rounded-full bg-neutral-100 p-1 dark:bg-neutral-800",
        size === "sm" && "self-start",
      )}
    >
      {options.map((option) => {
        const isSelected = option.value === value;

        return (
          <Button
            key={option.value}
            color="transparent"
            size="sm"
            aria-pressed={isSelected}
            className={cn(
              "relative isolate min-h-11 font-semibold",
              size === "sm" ? "w-auto px-3.5" : "flex-1",
              isSelected
                ? "text-neutral-950 dark:text-neutral-50"
                : "text-neutral-600 dark:text-neutral-400",
            )}
            onPress={() => onChange(option.value)}
          >
            {isSelected ? (
              <m.span
                layoutId={indicatorId}
                transition={toggleSpring}
                className="absolute inset-0 -z-10 rounded-full bg-white dark:bg-neutral-600"
              />
            ) : null}
            {option.label}
          </Button>
        );
      })}
    </fieldset>
  );
}

const EQUAL_SHARES = [20, 20, 20] as const;
const CUSTOM_SHARES = [30, 18, 12] as const;
const DINNER_TOTAL = 60;

function SplitDemo({
  isCustom,
  onCustomChange,
}: {
  isCustom: boolean;
  onCustomChange: (isCustom: boolean) => void;
}) {
  const formatMoney = useDemoMoney();
  const shares = isCustom ? CUSTOM_SHARES : EQUAL_SHARES;

  return (
    <>
      {/* The toggle wraps below the expense when both do not fit, as with longer labels
          such as "Personalizado" on a narrow phone, instead of squeezing the expense out. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <DemoExpenseRowInline symbol="🍕" title={t`Dinner`} amount={formatMoney(DINNER_TOTAL)} />
        <SegmentedControl<"equal" | "custom">
          label={t`Split mode`}
          size="sm"
          value={isCustom ? "custom" : "equal"}
          onChange={(value) => onCustomChange(value === "custom")}
          options={[
            { value: "equal", label: t`Equal` },
            { value: "custom", label: t`Custom` },
          ]}
        />
      </div>

      <ul aria-label={t`Shares`} className="flex flex-col gap-2">
        {DEMO_PEOPLE.map((person, position) => {
          const share = shares[position];

          return (
            <li key={person} className="flex items-center gap-2.5">
              <DemoAvatar name={person} className="size-7" />
              <span className="w-12 text-sm font-medium">{person}</span>
              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                <m.span
                  className="block h-full origin-left rounded-full bg-neutral-950 dark:bg-neutral-50"
                  initial={false}
                  animate={{ scaleX: share / DINNER_TOTAL }}
                  transition={toggleSpring}
                />
              </span>
              <AnimatedAmount value={formatMoney(share)} />
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** An amount that rolls to its new value instead of snapping. */
function AnimatedAmount({ value }: { value: string }) {
  const shouldReduceMotion = useReducedMotion() ?? false;

  return (
    <span className="relative flex w-16 justify-end overflow-hidden text-sm font-semibold tabular-nums">
      <AnimatePresence mode="popLayout" initial={false}>
        <m.span
          key={value}
          initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -10 }}
          transition={stepSpring}
        >
          {value}
        </m.span>
      </AnimatePresence>
    </span>
  );
}

function DemoExpenseRowInline({
  symbol,
  title,
  amount,
}: {
  symbol: string;
  title: string;
  amount: string;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span aria-hidden className="text-lg">
        {symbol}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-sm font-semibold">{title}</span>
        <span className="text-xs text-neutral-600 tabular-nums dark:text-neutral-400">
          {amount}
        </span>
      </span>
    </div>
  );
}

function OfflineDemo({
  status,
  onStatusChange,
}: {
  status: DemoSyncStatus;
  onStatusChange: (status: DemoSyncStatus) => void;
}) {
  const formatMoney = useDemoMoney();
  const isOffline = status === "offline";

  return (
    <>
      <div className="flex flex-col gap-3 rounded-2xl bg-neutral-100 p-3 dark:bg-neutral-800">
        <DemoExpenseRow symbol="🚕" title={t`Airport taxi`} amount={formatMoney(28)} />
        <div aria-live="polite" className="flex">
          <SyncPill status={status} />
        </div>
      </div>
      <p className="text-sm leading-snug text-neutral-600 dark:text-neutral-400">
        {isOffline
          ? t`No signal? It's saved on your phone and syncs when you're back.`
          : t`Everyone in the party sees it on their phone, instantly.`}
      </p>
      <Button
        color="neutral"
        size="sm"
        className="w-auto gap-1.5 self-start px-4 font-semibold"
        isDisabled={status === "syncing"}
        onPress={() => onStatusChange(isOffline ? "syncing" : "offline")}
      >
        <Icon icon={isOffline ? "lucide.wifi" : "lucide.wifi-off"} width={16} height={16} />
        {isOffline ? <Trans>Reconnect</Trans> : <Trans>Simulate offline</Trans>}
      </Button>
    </>
  );
}

function SettleDemo({
  isSettled,
  onSettledChange,
}: {
  isSettled: boolean;
  onSettledChange: (isSettled: boolean) => void;
}) {
  const formatMoney = useDemoMoney();
  const shouldReduceMotion = useReducedMotion() ?? false;

  const expenses = [
    { symbol: "🍕", amount: formatMoney(60) },
    { symbol: "🚕", amount: formatMoney(28) },
    { symbol: "🎟️", amount: formatMoney(45) },
  ];

  return (
    <>
      <div className="flex items-center gap-1.5">
        {expenses.map(({ symbol, amount }) => (
          <span
            key={symbol}
            className="flex h-7 items-center gap-1 rounded-full bg-neutral-100 px-2 text-xs font-semibold tabular-nums dark:bg-neutral-800"
          >
            <span aria-hidden>{symbol}</span>
            {amount}
          </span>
        ))}
      </div>

      <div className="relative flex h-14 items-center gap-2 overflow-hidden rounded-2xl bg-neutral-100 px-3 dark:bg-neutral-800">
        <AnimatePresence mode="popLayout" initial={false}>
          {isSettled ? (
            <m.span
              key="even"
              initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={toggleSpring}
              className="flex flex-1 items-center justify-center gap-2 font-semibold"
            >
              <Icon
                icon="lucide.circle-check"
                width={18}
                height={18}
                className="text-accent-600 dark:text-accent-400"
              />
              {t`All even`}
            </m.span>
          ) : (
            <m.span
              key="transfer"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
              transition={stepSpring}
              className="flex flex-1 items-center gap-2"
            >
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
            </m.span>
          )}
        </AnimatePresence>
      </div>

      <p className="text-sm leading-snug text-neutral-600 dark:text-neutral-400">
        {isSettled
          ? t`Everyone is even. Nothing left to pay.`
          : t`Three expenses, one transfer to settle up.`}
      </p>

      <Button
        color="neutral"
        size="sm"
        className="w-auto gap-1.5 self-start px-4 font-semibold"
        onPress={() => onSettledChange(!isSettled)}
      >
        {isSettled ? <Trans>Undo</Trans> : <Trans>Mark settled</Trans>}
      </Button>
    </>
  );
}
