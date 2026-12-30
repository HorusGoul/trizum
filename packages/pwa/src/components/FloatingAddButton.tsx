import { m, type MotionStyle } from "motion/react";
import { Button } from "@trizum/ui/Button";
import { Icon } from "@trizum/ui/Icon";
import { cn } from "@trizum/ui/utils";

export function FloatingAddButton({
  style,
  label,
  expanded = false,
  onPress,
}: {
  style: MotionStyle;
  label: string;
  expanded?: boolean;
  onPress?: () => void;
}) {
  return (
    <m.div
      style={style}
      className="floating-add-action right-safe-or-4 absolute bottom-[calc(var(--navigation-bottom)+0.875rem)] z-10 origin-[50%_125%] has-[:focus-visible]:pointer-events-auto! has-[:focus-visible]:transform-none! has-[:focus-visible]:opacity-100!"
    >
      <Button
        aria-label={label}
        color="accent"
        className={cn(
          "shadow-raised h-14",
          expanded
            ? "gap-2 bg-accent-600 pr-3.5 pl-5 font-semibold data-[hovered]:bg-accent-700 dark:bg-accent-600"
            : "w-14",
        )}
        onPress={onPress}
      >
        {expanded && label}
        <Icon icon="lucide.plus" className="size-7" />
      </Button>
    </m.div>
  );
}
