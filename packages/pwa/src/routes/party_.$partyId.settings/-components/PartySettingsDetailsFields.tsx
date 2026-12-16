import { Trans, useLingui } from "@lingui/react/macro";
import { AppEmojiField } from "#src/components/AppEmojiField.tsx";
import { getCurrencyOptions } from "#src/lib/currencies.ts";
import type { CurrencyCode } from "#src/lib/money.ts";
import type { AppFormApi } from "#src/lib/reactFormTypes.ts";
import {
  validatePartyDescription,
  validatePartySymbol,
  validatePartyTitle,
} from "#src/lib/validation.js";
import { AppTextField } from "@trizum/ui/fields/TextField";
import type { PartyDetailsFormValues } from "./types.js";

export function PartySettingsDetailsFields({
  form,
  currency,
}: {
  form: AppFormApi<PartyDetailsFormValues>;
  currency: CurrencyCode;
}) {
  const { t, i18n } = useLingui();

  const currencyName = getCurrencyOptions(i18n.locale).find(
    (option) => option.id === currency,
  )?.name;

  return (
    <>
      <div className="flex items-start gap-2">
        <form.Field
          name="name"
          validators={{
            onChange: ({ value }) => validatePartyTitle(value),
          }}
        >
          {(field) => (
            <AppTextField
              label={t`Name`}
              description={t`How do you want to call this party?`}
              minLength={1}
              maxLength={50}
              name={field.name}
              value={field.state.value}
              onChange={field.handleChange}
              onBlur={field.handleBlur}
              errorMessage={field.state.meta.errors?.join(", ")}
              isInvalid={field.state.meta.isTouched && field.state.meta.errors?.length > 0}
              className="flex-1"
            />
          )}
        </form.Field>

        <form.Field
          name="symbol"
          validators={{
            onChange: ({ value }) => validatePartySymbol(value),
          }}
        >
          {(field) => (
            <AppEmojiField
              label={t`Symbol`}
              visuallyHideLabel
              value={field.state.value}
              onChange={(value) => {
                // Exiting picker options live in a portal outside the disabled fieldset.
                if (!form.state.isSubmitting) field.handleChange(value);
              }}
              errorMessage={field.state.meta.errors?.join(", ")}
              isInvalid={field.state.meta.isTouched && field.state.meta.errors?.length > 0}
            />
          )}
        </form.Field>
      </div>

      <form.Field
        name="description"
        validators={{
          onChange: ({ value }) => validatePartyDescription(value),
        }}
      >
        {(field) => (
          <AppTextField
            label={t`Description`}
            description={t`What is this party about?`}
            maxLength={500}
            textArea={true}
            name={field.name}
            value={field.state.value}
            onChange={field.handleChange}
            onBlur={field.handleBlur}
            errorMessage={field.state.meta.errors?.join(", ")}
            isInvalid={field.state.meta.isTouched && field.state.meta.errors?.length > 0}
          />
        )}
      </form.Field>

      <dl className="flex flex-col gap-2">
        <dt className="text-sm leading-none font-medium text-neutral-950 dark:text-neutral-50">
          <Trans>Currency</Trans>
        </dt>
        <dd className="surface flex flex-wrap items-baseline gap-x-2 rounded-2xl px-3.5 py-2">
          <span className="font-semibold text-neutral-950 dark:text-neutral-50">{currency}</span>
          {currencyName && currencyName !== currency ? (
            <span className="text-neutral-600 dark:text-neutral-400">{currencyName}</span>
          ) : null}
        </dd>
        <dd className="text-sm text-neutral-600 dark:text-neutral-400">
          <Trans>Currency can't be changed after the party is created.</Trans>
        </dd>
      </dl>
    </>
  );
}
