import { useLingui } from "@lingui/react/macro";
import { type ReactNode } from "react";
import { Radio } from "react-aria-components";
import { AppTextField } from "@trizum/ui/fields/TextField";
import { Icon } from "@trizum/ui/Icon";
import { cn } from "@trizum/ui/utils";

export function ParticipantSearch({
  value,
  onChange,
  isDisabled,
}: {
  value: string;
  onChange: (value: string) => void;
  isDisabled?: boolean;
}) {
  const { t } = useLingui();
  const label = t`Search participants`;

  return (
    <AppTextField
      type="search"
      aria-label={label}
      placeholder={label}
      value={value}
      onChange={onChange}
      isDisabled={isDisabled}
      className="[&_input]:text-base [&_input::-webkit-search-cancel-button]:hidden"
    />
  );
}

export function ParticipantRadio({
  value,
  name,
  description,
  children,
}: {
  value: string;
  name: string;
  description?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Radio
      value={value}
      className={({ isFocusVisible, isPressed, isDisabled }) =>
        cn(
          "group relative flex min-h-14 cursor-pointer items-center px-4 py-3.5 outline-hidden transition-colors",
          isPressed && "bg-neutral-950/5 dark:bg-white/10",
          isFocusVisible && "ring-2 ring-accent-500 ring-inset dark:ring-accent-400",
          isDisabled && "cursor-not-allowed opacity-60",
        )
      }
    >
      {({ isSelected, isPressed }) => (
        <div
          className={cn(
            "flex w-full items-center justify-between gap-3 transition-transform duration-160 ease-out-strong",
            isPressed && "motion-safe:scale-[0.98]",
          )}
        >
          <span className="min-w-0 flex-1">
            <span className="block text-base font-medium wrap-anywhere text-neutral-950 dark:text-neutral-50">
              {name}
            </span>
            {description}
          </span>
          {children}
          <Icon
            icon={isSelected ? "lucide.circle-check" : "lucide.circle"}
            className={cn(
              "size-6 shrink-0 transition-colors",
              isSelected
                ? "text-accent-500 dark:text-accent-400"
                : "text-neutral-300 dark:text-neutral-600",
            )}
          />
        </div>
      )}
    </Radio>
  );
}
