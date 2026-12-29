import { use, useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";
import { useBackTarget, useStackCovered, useStackIsAnimated } from "@trizum/router/stack";
import { ModalSheetNavigationContext } from "@trizum/ui/modalSheetNavigation";
import { animate, motion, useMotionValue, useReducedMotion } from "motion/react";
import { ScreenHeader } from "#src/components/ScreenHeader.tsx";

export function TransferDebtLayout({
  title,
  children,
  onBackPress,
  step,
  footer,
}: {
  title?: string;
  children: React.ReactNode;
  onBackPress?: () => void;
  step?: string;
  footer?: React.ReactNode;
}) {
  const covered = useStackCovered();
  const animated = useStackIsAnimated();
  const navigation = use(ModalSheetNavigationContext);
  const localBack = !!onBackPress && !covered;
  const content = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();
  const x = useMotionValue(0);
  const back = useEffectEvent(() => onBackPress?.());

  useEffect(() => {
    if (!localBack || animated) return;

    return navigation?.register(() => {
      back();

      return false;
    });
  }, [localBack, animated, navigation]);

  useBackTarget(localBack && animated, {
    begin: () => x.stop(),
    update: (progress) => {
      if (!reduced) x.set(progress * (content.current?.clientWidth ?? 0));
    },
    cancel: () => {
      void animate(x, 0, { type: "spring", stiffness: 440, damping: 42 });
    },
    commit: () => {
      x.jump(0);
      onBackPress?.();
    },
  });

  useLayoutEffect(() => {
    if (covered || !step) return;
    content.current?.scrollIntoView({ block: "start" });
    content.current?.focus({ preventScroll: true });
  }, [step, covered]);

  return (
    <div className="flex min-h-full flex-col">
      {title && <ScreenHeader title={title} onBackPress={onBackPress} />}
      <motion.section
        ref={content}
        style={{ x }}
        tabIndex={-1}
        aria-label={title}
        className="px-safe-or-4 pb-safe-offset-6 container flex flex-1 scroll-mt-24 flex-col gap-6 pt-4 wrap-anywhere outline-none"
      >
        {children}
      </motion.section>
      {footer && (
        <div className="navigation-footer px-safe-or-4 pb-safe-offset-4 sticky bottom-0 z-10 container pt-3">
          {footer}
        </div>
      )}
    </div>
  );
}
