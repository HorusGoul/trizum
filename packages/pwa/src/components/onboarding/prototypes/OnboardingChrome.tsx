import { t } from "@lingui/core/macro";
import { Icon, type IconProps } from "@trizum/ui/Icon";
import { IconButton } from "@trizum/ui/IconButton";
import { cn } from "@trizum/ui/utils";
import { AnimatePresence, m, useIsPresent, useReducedMotion, type Variants } from "motion/react";
import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { mergeRefs } from "react-aria";
import { ProgressBar as AriaProgressBar } from "react-aria-components";
import { stepSpring, type DemoSyncStatus, type StepDirection } from "./onboardingShared.ts";

function getStepVariants(shouldReduceMotion: boolean): Variants {
  if (shouldReduceMotion) {
    return { enter: { opacity: 0 }, center: { opacity: 1 }, exit: { opacity: 0 } };
  }

  return {
    enter: (direction: StepDirection) => ({ opacity: 0, x: direction * 32 }),
    center: { opacity: 1, x: 0 },
    exit: (direction: StepDirection) => ({ opacity: 0, x: direction * -32 }),
  };
}

/** Marks the heading that takes focus when its step appears. Set by `StepTitle`. */
const STEP_HEADING_SELECTOR = "[data-step-heading]";

/**
 * Swaps step content with a short lateral slide in the direction of travel, or a
 * cross-fade when the user prefers reduced motion. The parent must be `relative`.
 *
 * After the first step, each step that appears moves focus to its `StepTitle`, so keyboard
 * and screen reader users start reading the new step. The step shown on load does not take
 * focus. Pass `focusHeading={false}` for content that changes under a control that should
 * keep focus, such as a carousel's Next button.
 */
export function StepTransition({
  stepKey,
  direction,
  className,
  focusHeading = true,
  children,
}: {
  stepKey: string;
  direction: StepDirection;
  className?: string;
  focusHeading?: boolean;
  children: ReactNode;
}) {
  // Counts step changes, so the step that appears (or comes back while still leaving) knows
  // to take focus, and the one shown on load does not.
  const [{ shownKey, changeCount }, setShown] = useState({ shownKey: stepKey, changeCount: 0 });

  if (shownKey !== stepKey) setShown({ shownKey: stepKey, changeCount: changeCount + 1 });

  return (
    <AnimatePresence mode="popLayout" initial={false} custom={direction}>
      <StepPane
        key={stepKey}
        direction={direction}
        className={className}
        focusRequest={focusHeading ? changeCount : 0}
      >
        {children}
      </StepPane>
    </AnimatePresence>
  );
}

/** A step on its way in or out. Once it starts leaving, it can no longer be reached. */
function StepPane({
  direction,
  className,
  focusRequest,
  children,
  ref,
}: {
  direction: StepDirection;
  className?: string;
  /** Changes each time this step becomes the current one; 0 never takes focus. */
  focusRequest: number;
  children: ReactNode;
  /** Passed by `AnimatePresence`, which measures a leaving step to pop it out of the layout. */
  ref?: Ref<HTMLDivElement>;
}) {
  const shouldReduceMotion = useReducedMotion() ?? false;
  const isPresent = useIsPresent();
  const paneRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const pane = paneRef.current;

    // A leaving step keeps its last props, so only the current one acts on a request. A step
    // that focused a field of its own, such as the first thing to type, keeps it.
    if (focusRequest === 0 || !isPresent || !pane || pane.contains(document.activeElement)) {
      return;
    }

    function tryFocusHeading() {
      if (!pane || pane.contains(document.activeElement)) return true;

      const heading = pane.querySelector<HTMLElement>(STEP_HEADING_SELECTOR);

      if (!heading) return false;

      heading.focus({ preventScroll: true });

      return true;
    }

    if (tryFocusHeading()) return;

    // Steps inside Suspense (such as the sign-in finale loading the created party) mount their
    // heading after the pane appears. Observe until it renders, then focus once and disconnect.
    const observer = new MutationObserver(() => {
      if (tryFocusHeading()) observer.disconnect();
    });

    observer.observe(pane, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
    };
  }, [focusRequest, isPresent]);

  return (
    <m.div
      ref={mergeRefs(paneRef, ref)}
      custom={direction}
      variants={getStepVariants(shouldReduceMotion)}
      initial="enter"
      animate="center"
      exit="exit"
      transition={stepSpring}
      className={className}
      inert={!isPresent || undefined}
      aria-hidden={!isPresent || undefined}
    >
      {children}
    </m.div>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "text-xl font-bold tracking-tight text-neutral-950 dark:text-neutral-50",
        className,
      )}
    >
      trizum
    </span>
  );
}

export function BackStepButton({ onPress }: { onPress: () => void }) {
  return (
    <IconButton
      icon="lucide.arrow-left"
      aria-label={t`Back`}
      className="shrink-0"
      onPress={onPress}
    />
  );
}

/** A thin continuous progress bar, for flows with a known number of steps. */
export function ProgressBar({ value, label }: { value: number; label: string }) {
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 100);

  return (
    <AriaProgressBar aria-label={label} value={percent} className="flex-1">
      <div className="h-1.5 overflow-hidden rounded-full bg-neutral-950/10 dark:bg-white/15">
        <m.div
          className="bg-accent-500 dark:bg-accent-400 h-full origin-left rounded-full"
          initial={false}
          animate={{ scaleX: percent / 100 }}
          transition={stepSpring}
        />
      </div>
    </AriaProgressBar>
  );
}

/**
 * The step's main heading: the page's `h1`, which `StepTransition` focuses when the step
 * appears. Use one per step.
 */
export function StepTitle({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <h1
      data-step-heading
      tabIndex={-1}
      className={cn(
        "leading-tight font-bold tracking-tight text-balance text-neutral-950 outline-hidden dark:text-neutral-50",
        className,
      )}
    >
      {children}
    </h1>
  );
}

export function StepHeading({
  title,
  subtitle,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <StepTitle className="text-[1.75rem]">{title}</StepTitle>
      {subtitle ? (
        <p className="text-base leading-snug text-pretty text-neutral-600 dark:text-neutral-400">
          {subtitle}
        </p>
      ) : null}
    </div>
  );
}

/** A small aside that explains one feature in context. */
export function FeatureTip({ icon, children }: { icon: IconProps["icon"]; children: ReactNode }) {
  return (
    <aside className="surface flex items-start gap-3 rounded-2xl p-3.5">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">
        <Icon icon={icon} width={16} height={16} />
      </span>
      <p className="text-sm leading-snug text-neutral-600 dark:text-neutral-400">{children}</p>
    </aside>
  );
}

/** A round initial standing in for a person in the demo cards. */
export function DemoAvatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-xs font-semibold text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200",
        className,
      )}
    >
      {name.slice(0, 1)}
    </span>
  );
}

/** An emoji on a rounded fill, the way parties and expenses show their symbol. */
export function DemoSymbol({ symbol, className }: { symbol: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-10 shrink-0 items-center justify-center rounded-2xl bg-neutral-100 text-xl dark:bg-neutral-800",
        className,
      )}
    >
      {symbol}
    </span>
  );
}

/** The "You" marker, one of the few places accent belongs. */
export function YouBadge() {
  return (
    <span className="bg-accent-500/15 text-accent-700 dark:text-accent-300 shrink-0 rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold">
      {t`You`}
    </span>
  );
}

/** "Saved offline" flipping to "Synced", the way a party shows its sync state. */
export function SyncPill({ status }: { status: DemoSyncStatus }) {
  const shouldReduceMotion = useReducedMotion() ?? false;

  const icon: IconProps["icon"] =
    status === "synced"
      ? "lucide.check"
      : status === "syncing"
        ? "lucide.refresh-cw"
        : "lucide.wifi-off";

  return (
    <span className="relative flex h-7 items-center overflow-hidden rounded-full bg-neutral-100 px-2.5 text-xs font-semibold text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">
      <AnimatePresence mode="popLayout" initial={false}>
        <m.span
          key={status}
          className="flex items-center gap-1.5 whitespace-nowrap"
          // Labels roll vertically, or only fade when the user prefers reduced motion.
          initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
          animate={shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
          exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
          transition={stepSpring}
        >
          <Icon
            icon={icon}
            width={12}
            height={12}
            className={cn(
              status === "synced" && "text-accent-600 dark:text-accent-400",
              status === "syncing" && "motion-safe:animate-spin",
            )}
          />
          {status === "synced"
            ? t`Synced across 3 devices`
            : status === "syncing"
              ? t`Syncing…`
              : t`Saved offline`}
        </m.span>
      </AnimatePresence>
    </span>
  );
}

export function DemoExpenseRow({
  symbol,
  title,
  amount,
}: {
  symbol: string;
  title: string;
  amount: string;
}) {
  return (
    <div className="flex items-center gap-3">
      <DemoSymbol symbol={symbol} className="size-9 text-lg" />
      <span className="flex-1 truncate text-sm font-medium">{title}</span>
      <span className="text-sm font-semibold tabular-nums">{amount}</span>
    </div>
  );
}
