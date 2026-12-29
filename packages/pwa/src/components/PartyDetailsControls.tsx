import { useLingui as useLinguiContext } from "@lingui/react";
import { Trans, useLingui } from "@lingui/react/macro";
import { Button } from "@trizum/ui/Button";
import { Icon } from "@trizum/ui/Icon";
import { ListBox, ListBoxItem } from "@trizum/ui/ListBox";
import {
  ModalSheet,
  ModalSheetContent,
  ModalSheetHeader,
  ModalSheetSection,
  ModalSheetTitle,
} from "@trizum/ui/ModalSheet";
import { RowButton } from "@trizum/ui/RowButton";
import { fieldSurface, labelVariants } from "@trizum/ui/fields/Field.styles";
import { Input } from "@trizum/ui/fields/TextField";
import { cn } from "@trizum/ui/utils";
import { useState } from "react";
import { SearchField } from "react-aria-components";
import {
  formatCurrencyShortLabel,
  getCurrencyOptions,
  getPartyPresets,
  QUICK_CURRENCIES,
  type CurrencyOption,
  type PartyPreset,
} from "#src/lib/currencies.ts";
import { isCurrencyCode, type CurrencyCode } from "#src/lib/money.ts";

/** One-tap starters for a new party, in a row that scrolls sideways. */
export function PartyPresetChips({
  onSelect,
  className,
  isDisabled,
}: {
  onSelect: (preset: PartyPreset) => void;
  className?: string;
  isDisabled?: boolean;
}) {
  // `_` changes with the language, so the preset names follow a language switch.
  const { _ } = useLinguiContext();

  return (
    <div className={cn("flex [scrollbar-width:none] gap-2 overflow-x-auto", className)}>
      {getPartyPresets(_).map((preset) => (
        <Button
          key={preset.id}
          color="neutral"
          size="sm"
          className="w-auto shrink-0 gap-1.5 px-3.5 font-medium text-neutral-700 dark:text-neutral-300"
          isDisabled={isDisabled}
          onPress={() => onSelect(preset)}
        >
          <span aria-hidden>{preset.symbol}</span>
          {preset.name}
        </Button>
      ))}
    </div>
  );
}

function matchesCurrencyQuery(option: CurrencyOption, query: string) {
  const needle = query.trim().toLocaleLowerCase();

  if (!needle) return true;

  return [option.id, option.name, option.symbol].some((value) =>
    value.toLocaleLowerCase().includes(needle),
  );
}

/**
 * A row in a grouped list showing the chosen currency. Pressing it opens a sheet with the
 * common currencies as pills and a searchable list of all of them.
 */
export function CurrencyPickerRow({
  fieldClassName,
  onBlur,
  value,
  onChange,
  isDisabled,
}: {
  fieldClassName?: string;
  onBlur?: () => void;
  value: CurrencyCode;
  onChange: (currency: CurrencyCode) => void;
  isDisabled?: boolean;
}) {
  const { t, i18n } = useLingui();
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  // Named in the app's language, so switching it renames the currencies too.
  const options = getCurrencyOptions(i18n.locale);
  const filteredOptions = options.filter((option) => matchesCurrencyQuery(option, query));

  function close() {
    setIsOpen(false);
    setQuery("");
    onBlur?.();
  }

  function select(currency: CurrencyCode) {
    if (currency !== value) onChange(currency);
    close();
  }

  return (
    <>
      {fieldClassName !== undefined ? (
        <div className={cn("flex min-w-0 flex-col gap-2", fieldClassName)}>
          <span className={labelVariants}>
            <Trans>Currency</Trans>
          </span>
          <RowButton
            aria-label={t`${value} Currency`}
            aria-haspopup="dialog"
            className={cn(
              "flex h-10 w-full items-center justify-between gap-2 rounded-2xl px-3.5 text-sm",
              fieldSurface,
            )}
            isDisabled={isDisabled}
            onPress={() => setIsOpen(true)}
          >
            <span className="truncate">
              {value} · {options.find((option) => option.id === value)?.name}
            </span>
            <Icon
              icon="lucide.chevron-down"
              className="size-4 shrink-0 text-neutral-400 dark:text-neutral-500"
            />
          </RowButton>
        </div>
      ) : (
        <RowButton
          aria-haspopup="dialog"
          className="flex min-h-14 items-center gap-3 px-4 py-3"
          isDisabled={isDisabled}
          onPress={() => setIsOpen(true)}
        >
          <span className="flex-1 text-base text-neutral-950 dark:text-neutral-50">
            <Trans>Currency</Trans>
          </span>
          <span className="text-base text-neutral-500 tabular-nums dark:text-neutral-400">
            {formatCurrencyShortLabel(value, options)}
          </span>
          <Icon
            icon="lucide.chevron-right"
            className="size-5 shrink-0 text-neutral-400 dark:text-neutral-500"
          />
        </RowButton>
      )}

      <ModalSheet
        isOpen={isOpen}
        onOpenChange={(open) => {
          if (open) setIsOpen(true);
          else close();
        }}
      >
        <ModalSheetHeader className="pb-1">
          <ModalSheetSection className="flex flex-col gap-4">
            <ModalSheetTitle className="text-xl font-bold">
              <Trans>Currency</Trans>
            </ModalSheetTitle>

            <fieldset aria-label={t`Popular currencies`} className="flex flex-wrap gap-2">
              {QUICK_CURRENCIES.map((code) => (
                <Button
                  key={code}
                  color={code === value ? "accent" : "neutral"}
                  size="md"
                  className="w-auto px-4 text-sm font-semibold"
                  aria-pressed={code === value}
                  onPress={() => select(code)}
                >
                  {code}
                </Button>
              ))}
            </fieldset>

            <SearchField
              aria-label={t`Search currencies`}
              value={query}
              onChange={setQuery}
              className="relative"
            >
              <Icon
                icon="lucide.search"
                className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-neutral-400 dark:text-neutral-500"
              />
              <Input
                placeholder={t`Search currencies…`}
                className="h-11 pl-10 text-base [&::-webkit-search-cancel-button]:hidden"
              />
            </SearchField>
          </ModalSheetSection>
        </ModalSheetHeader>

        {/* The ListBox is the one scroller, so keyboard paging (Page Up / Page Down) measures
            the visible list, rows run to the sheet's bottom edge with safe-area padding inside,
            and the sheet stays steady while a search narrows the list. */}
        <ModalSheetContent disableScroll>
          <ListBox
            aria-label={t`All currencies`}
            items={filteredOptions}
            selectionMode="single"
            selectedKeys={[value]}
            onSelectionChange={(keys) => {
              if (keys === "all") return;

              const key = String([...keys][0] ?? "");

              // Pressing the current currency deselects it: it is picked again, so the
              // sheet still closes.
              if (!key) close();
              else if (isCurrencyCode(key)) select(key);
            }}
            renderEmptyState={() => t`No currencies found`}
            className="pb-safe-offset-4 h-[min(50vh,28rem)] min-h-0 flex-auto overflow-y-auto rounded-none bg-transparent px-2 pt-2 sm:px-3 dark:bg-transparent"
          >
            {(option) => (
              <ListBoxItem
                id={option.id}
                textValue={`${option.id} ${option.name}`}
                className="min-h-14 gap-3 px-2 py-2"
              >
                <span
                  aria-hidden
                  className="flex h-10 min-w-10 shrink-0 items-center justify-center rounded-xl bg-neutral-100 px-1.5 text-sm font-semibold text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
                >
                  {option.symbol}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-base font-semibold text-neutral-950 dark:text-neutral-50">
                    {option.id}
                  </span>
                  <span className="truncate text-sm text-neutral-600 dark:text-neutral-400">
                    {option.name}
                  </span>
                </span>
              </ListBoxItem>
            )}
          </ListBox>
        </ModalSheetContent>
      </ModalSheet>
    </>
  );
}
