import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { Button } from "@trizum/ui/Button";
import { Label } from "@trizum/ui/fields/Field";
import { AppSelect, SelectItem } from "@trizum/ui/Select";
import { cn } from "@trizum/ui/utils";
import { useState } from "react";
import { Radio, RadioGroup } from "react-aria-components";
import {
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
}: {
  onSelect: (preset: PartyPreset) => void;
  className?: string;
}) {
  return (
    <div className={cn("flex [scrollbar-width:none] gap-2 overflow-x-auto", className)}>
      {getPartyPresets().map((preset) => (
        <Button
          key={preset.id}
          color="neutral"
          size="sm"
          className="w-auto shrink-0 gap-1.5 px-3 font-medium"
          onPress={() => onSelect(preset)}
        >
          <span aria-hidden>{preset.symbol}</span>
          {preset.name}
        </Button>
      ))}
    </div>
  );
}

/** Common currencies as pills, with the full list one tap away. */
export function CurrencyQuickPicker({
  value,
  onChange,
}: {
  value: CurrencyCode;
  onChange: (currency: CurrencyCode) => void;
}) {
  const [isAllCurrenciesOpen, setIsAllCurrenciesOpen] = useState(false);
  const quickCurrencies: CurrencyCode[] = [...QUICK_CURRENCIES];

  if (!quickCurrencies.includes(value)) quickCurrencies.push(value);

  return (
    <div className="flex flex-col gap-2">
      <RadioGroup
        orientation="horizontal"
        value={value}
        onChange={(selected) => {
          if (isCurrencyCode(selected)) onChange(selected);
        }}
        className="flex flex-col gap-2"
      >
        <Label>{t`Currency`}</Label>
        <div className="flex flex-wrap gap-2">
          {quickCurrencies.map((code) => (
            <Radio
              key={code}
              value={code}
              className={({ isSelected, isFocusVisible, isPressed }) =>
                cn(
                  "flex h-11 min-h-11 cursor-default items-center rounded-full px-4 text-sm font-semibold outline-hidden transition-colors",
                  isSelected
                    ? "bg-accent-500 text-white"
                    : "bg-neutral-100 text-neutral-950 dark:bg-neutral-800 dark:text-neutral-50",
                  !isSelected && isPressed && "bg-neutral-200 dark:bg-neutral-700",
                  isFocusVisible && "ring-accent-500 dark:ring-accent-400 ring-2 ring-offset-2",
                )
              }
            >
              {code}
            </Radio>
          ))}
          <Button
            color="transparent"
            size="sm"
            className="min-h-11 w-auto px-3 font-medium text-neutral-600 dark:text-neutral-400"
            aria-expanded={isAllCurrenciesOpen}
            onPress={() => setIsAllCurrenciesOpen((open) => !open)}
          >
            {isAllCurrenciesOpen ? <Trans>Fewer</Trans> : <Trans>More…</Trans>}
          </Button>
        </div>
      </RadioGroup>

      {isAllCurrenciesOpen ? (
        <AppSelect<CurrencyOption>
          aria-label={t`All currencies`}
          items={getCurrencyOptions()}
          selectedKey={value}
          onSelectionChange={(selected) => {
            const key = String(selected);

            if (isCurrencyCode(key)) onChange(key);
          }}
        >
          {(option) => (
            <SelectItem
              key={option.id}
              value={option}
              textValue={`${option.id} ${option.symbol} - ${option.name}`}
            >
              {option.symbol} - {option.name}
            </SelectItem>
          )}
        </AppSelect>
      ) : null}
    </div>
  );
}
