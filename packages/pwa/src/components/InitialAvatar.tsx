import { Icon } from "@trizum/ui/Icon";
import { cn, type ClassName } from "@trizum/ui/utils";
import { getNameInitial } from "#src/lib/nameInitial.ts";

/**
 * A round neutral avatar with a person's initial, or a person icon while the name is blank.
 * Decorative: the name next to it is what assistive technology reads.
 */
export function InitialAvatar({ name, className }: { name: string; className?: ClassName }) {
  const initial = getNameInitial(name);

  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-10 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-base font-semibold text-neutral-700 select-none dark:bg-neutral-800 dark:text-neutral-200",
        className,
      )}
    >
      {initial || <Icon icon="lucide.user" className="size-5" />}
    </span>
  );
}
