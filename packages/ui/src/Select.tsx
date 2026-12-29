import { focusSheetRow } from "./focusSheetRow.js";
import { use, type ReactNode } from "react";
import { Overlay } from "react-aria";
import { useMediaQuery } from "./useMediaQuery.js";
import {
  ModalSheet,
  ModalSheetHeader,
  ModalSheetTitle,
  ModalSheetContent,
  ModalSheetSection,
} from "./ModalSheet.js";
import {
  Button as AriaButton,
  type ButtonProps as AriaButtonProps,
  ListBox as AriaListBox,
  type ListBoxProps as AriaListBoxProps,
  type PopoverProps as AriaPopoverProps,
  Select as AriaSelect,
  SelectStateContext,
  type SelectProps as AriaSelectProps,
  SelectValue as AriaSelectValue,
  type SelectValueProps as AriaSelectValueProps,
  type ValidationResult as AriaValidationResult,
  composeRenderProps,
  Text,
} from "react-aria-components";

import { cn } from "./utils.js";
import { fieldSurface } from "./fields/Field.styles.js";

import { FieldError, Label } from "./fields/Field.js";
import { ListBoxCollection, ListBoxHeader, ListBoxItem, ListBoxSection } from "./ListBox.js";
import { Popover } from "./Popover.js";
import { Icon } from "./Icon.js";

const Select = AriaSelect;

const SelectItem = ListBoxItem;

const SelectHeader = ListBoxHeader;

const SelectSection = ListBoxSection;

const SelectCollection = ListBoxCollection;

const SelectValue = <T extends object>({ className, ...props }: AriaSelectValueProps<T>) => (
  <AriaSelectValue
    className={composeRenderProps(className, (className) =>
      cn(
        "min-w-0 flex-1 line-clamp-1 data-[placeholder]:text-neutral-400 dark:data-[placeholder]:text-neutral-500",
        /* Description */
        "[&>[slot=description]]:hidden",
        className,
      ),
    )}
    {...props}
  />
);

const SelectTrigger = ({ className, children, ...props }: AriaButtonProps) => (
  <AriaButton
    className={composeRenderProps(className, (className) =>
      cn(
        "flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-2xl px-3.5 py-2 text-start text-sm transition-shadow",
        fieldSurface,
        /* Disabled */
        "data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50",
        /* Focused */
        "data-[focus-visible]:outline-hidden data-[focus-visible]:ring-2 data-[focus-visible]:ring-accent-500 dark:data-[focus-visible]:ring-accent-400",
        /* Open */
        "data-[pressed]:ring-2 data-[pressed]:ring-accent-500 dark:data-[pressed]:ring-accent-400",
        /* Invalid */
        "group-data-[invalid]:ring-2 group-data-[invalid]:ring-danger-500 dark:group-data-[invalid]:ring-danger-400",
        /* Resets */
        "focus-visible:outline-hidden",
        className,
      ),
    )}
    {...props}
  >
    {composeRenderProps(children, (children) => (
      <>
        {children}
        <Icon
          icon="lucide.chevron-down"
          className="size-4 shrink-0 text-neutral-400 dark:text-neutral-500"
        />
      </>
    ))}
  </AriaButton>
);

const SelectPopover = ({ className, ...props }: AriaPopoverProps) => (
  <Popover
    className={composeRenderProps(className, (className) =>
      cn(
        /* As wide as its trigger, so it opens from the middle of the shared edge rather than a corner. */
        "w-[var(--trigger-width)] origin-top data-[placement=top]:origin-bottom",
        className,
      ),
    )}
    {...props}
  />
);

function SelectSurface({
  label,
  children,
  ...props
}: Omit<AriaPopoverProps, "children"> & { label: string; children: ReactNode }) {
  const state = use(SelectStateContext);
  const compact = useMediaQuery("(max-width: 767px)");

  if (!compact || !state) return <SelectPopover {...props}>{children}</SelectPopover>;

  return (
    <Overlay disableFocusManagement>
      <ModalSheet
        aria-label={label}
        isOpen={state.isOpen}
        onOpenChange={(open) => state.setOpen(open)}
      >
        <ModalSheetHeader>
          <ModalSheetSection>
            <ModalSheetTitle>{label}</ModalSheetTitle>
          </ModalSheetSection>
        </ModalSheetHeader>
        <ModalSheetContent className="[&_[role=listbox]]:py-0 [&_[role=option]]:min-h-14 [&_[role=option]]:pl-2 [&_[role=option]]:text-base">
          <div
            ref={state.isOpen ? (node) => focusSheetRow(node) : undefined}
            onKeyDownCapture={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                state.close();
              }
            }}
          >
            {children}
          </div>
        </ModalSheetContent>
      </ModalSheet>
    </Overlay>
  );
}

const SelectListBox = <T extends object>({ className, ...props }: AriaListBoxProps<T>) => (
  <AriaListBox
    className={composeRenderProps(className, (className) =>
      cn("max-h-[inherit] overflow-auto rounded-[inherit] p-2 outline-hidden", className),
    )}
    {...props}
  />
);

interface AppSelectProps<T extends object> extends Omit<AriaSelectProps<T>, "children"> {
  label?: string;
  mobilePresentation?: "popover" | "sheet";
  description?: string;
  errorMessage?: string | ((validation: AriaValidationResult) => string);
  items?: Iterable<T>;
  children: React.ReactNode | ((item: T) => React.ReactNode);
}

function AppSelect<T extends object>({
  label,
  mobilePresentation = "popover",
  description,
  errorMessage,
  children,
  className,
  items,
  ...props
}: AppSelectProps<T>) {
  const options = <SelectListBox items={items}>{children}</SelectListBox>;

  return (
    <Select
      className={composeRenderProps(className, (className) =>
        cn("group flex flex-col gap-2", className),
      )}
      {...props}
    >
      <Label>{label}</Label>
      <SelectTrigger>
        <SelectValue />
      </SelectTrigger>
      {description && (
        <Text className="text-sm text-neutral-600 dark:text-neutral-400" slot="description">
          {description}
        </Text>
      )}
      <FieldError>{errorMessage}</FieldError>
      {mobilePresentation === "sheet" && label ? (
        <SelectSurface label={label}>{options}</SelectSurface>
      ) : (
        <SelectPopover>{options}</SelectPopover>
      )}
    </Select>
  );
}

export {
  Select,
  SelectValue,
  SelectTrigger,
  SelectItem,
  SelectPopover,
  SelectSurface,
  SelectHeader,
  SelectListBox,
  SelectSection,
  SelectCollection,
  AppSelect,
};

export type { AppSelectProps };
