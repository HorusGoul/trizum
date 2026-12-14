import { trackEvent } from "#src/lib/analytics.ts";
import { Trans } from "@lingui/react/macro";
import { t } from "@lingui/core/macro";
import type { ExpenseUser } from "#src/lib/expenses.js";
import { useForm, useStore, type Updater } from "@tanstack/react-form";
import { BackButton } from "./BackButton";
import { Suspense, use, useEffect, useId, useImperativeHandle, useRef, useState } from "react";
import { useFilter } from "react-aria";
import { IconButton } from "@trizum/ui/IconButton";
import { useLingui } from "@lingui/react";
import { validateExpenseTitle } from "#src/lib/validation.js";
import { AppNumberField, AppTextField } from "@trizum/ui/fields/TextField";
import { CurrencyField } from "./CurrencyField";
import { convertToUnits } from "#src/lib/expenses.js";
import { toast } from "sonner";
import { useExpenseParticipants } from "#src/hooks/useExpenseParticipants.ts";
import { Alert, AlertTitle } from "@trizum/ui/Alert";
import { Checkbox } from "@trizum/ui/Checkbox";
import type { PartyParticipant } from "#src/models/party.ts";
import { AppSelect, SelectItem } from "@trizum/ui/Select";
import { Tooltip, TooltipTrigger } from "@trizum/ui/Tooltip";
import { AppDatePicker } from "@trizum/ui/DatePicker";
import { fromDate, getLocalTimeZone, type ZonedDateTime } from "@internationalized/date";
import { Icon } from "@trizum/ui/Icon";
import { Button } from "@trizum/ui/Button";
import { RowButton } from "@trizum/ui/RowButton";
import { TileButton } from "@trizum/ui/TileButton";
import { useMediaFile } from "#src/hooks/useMediaFile.ts";
import { Skeleton } from "@trizum/ui/Skeleton";
import type { MediaFile } from "#src/models/media.ts";
import { getImageUploadErrorMessage, useMediaFileActions } from "#src/hooks/useMediaFileActions.ts";
import {
  compressionPresets,
  ImageProcessingError,
  imageCaptureAccept,
  imageUploadAccept,
} from "#src/lib/imageCompression.ts";
import {
  getNativeCameraCaptureFile,
  isNativeCameraCancel,
  shouldUseNativeCameraCapture,
} from "#src/lib/nativeCamera.ts";
import { getLogger } from "#src/lib/log.ts";
import { MediaGalleryContext } from "@trizum/ui/MediaGalleryContext";
import type { AppFormApi } from "#src/lib/reactFormTypes.ts";
import {
  type ExpenseEditorFormValues,
  type ExpenseEditorMode,
  getExpenseEditorValidationResult,
  getExpenseEditorUnitShares,
  type ExpenseEditorShares,
} from "#src/lib/expenseEditor.ts";
import { ExpenseEditorValidationStatus } from "./ExpenseEditorValidationStatus.tsx";
import { ExpenseCurrencyFields } from "./ExpenseCurrencyFields";
import { cn } from "@trizum/ui/utils";
import { useCurrentParty } from "#src/hooks/useParty.ts";
import { useAppSession } from "#src/lib/auth-client.ts";
import { getReceiptDraftValues } from "#src/lib/receiptSuggestions.ts";
import { applyReceiptSuggestions } from "#src/lib/receiptSuggestionEdits.ts";
import { useExchangeRates } from "#src/hooks/useExchangeRates.ts";
import type { CurrencyCode } from "#src/lib/money.ts";
import { ReceiptSuggestionsSheet } from "./ReceiptSuggestionsSheet";
import { useReceiptSuggestions, type ReceiptImage } from "./useReceiptSuggestions";

import { CalculatorValidationContext } from "./CalculatorValidationContext";
import { CurrencyContext } from "./CurrencyContext";
import {
  getExpenseEditorCurrencyAmount,
  getExpenseEditorDraftValues,
  getExpenseEditorStoredValues,
} from "#src/lib/expenseEditorCurrency.ts";

export type { ExpenseEditorFormValues };

export interface ExpenseEditorRef {
  setValues: (values: ExpenseEditorFormValues) => void;
}

const logger = getLogger("components", "ExpenseEditor");

interface ExpenseEditorProps {
  mode: ExpenseEditorMode;
  isPrefilled?: boolean;
  title: string;
  onSubmit: (values: ExpenseEditorFormValues) => void | Promise<void>;
  onChange?: (
    previousValues: ExpenseEditorFormValues,
    currentValues: ExpenseEditorFormValues,
  ) => void;
  defaultValues: ExpenseEditorFormValues;
  ref?: React.RefObject<ExpenseEditorRef | null>;
  autoFocus?: boolean;
  /** Optional callback to view a photo at a given index (for route-based gallery) */
  onViewPhoto?: (index: number) => void;
  activeCalculatorId?: string;
  onOpenCalculator?: (calculatorId: string) => void;
  onCloseCalculator?: () => void;
}

type ExpenseEditorFormApi = AppFormApi<ExpenseEditorFormValues>;

type FieldFocusHandlersFactory = (field: { name: string; handleBlur: () => void }) => {
  onFocus: () => void;
  onBlur: () => void;
};

export function ExpenseEditor({
  mode,
  isPrefilled = false,
  title,
  onSubmit,
  defaultValues,
  onChange,
  ref,
  autoFocus = true,
  onViewPhoto,
  activeCalculatorId,
  onOpenCalculator,
  onCloseCalculator,
}: ExpenseEditorProps) {
  const { i18n } = useLingui();
  const { party } = useCurrentParty();
  const partyCurrency = party.currency;
  const saveInFlightRef = useRef(false);
  const participantPromptRef = useRef<HTMLDivElement>(null);
  const savedValuesRef = useRef(defaultValues);
  const [invalidCalculatorId, setInvalidCalculatorId] = useState<string>();
  const [isValidationDialogOpen, setIsValidationDialogOpen] = useState(false);

  const unsortedParticipants = useExpenseParticipants({
    paidBy: {
      [defaultValues.paidBy]: 1,
    },
    shares: defaultValues.shares,
  });

  const participants = unsortedParticipants.slice();
  participants.sort((a, b) => a.name.localeCompare(b.name, i18n.locale));

  const formDefaultValues: ExpenseEditorFormValues = getExpenseEditorDraftValues({
    ...defaultValues,
    originalAmount: defaultValues.originalAmount ?? null,
    exchangeRate: defaultValues.exchangeRate ?? null,
    shares:
      defaultValues.shares ||
      participants.reduce<Record<ExpenseUser, { type: "divide" | "exact"; value: number }>>(
        (acc, { id }) => {
          acc[id] = { type: "divide" as const, value: 1 };

          return acc;
        },
        {},
      ),
  });

  const form = useForm({
    defaultValues: formDefaultValues,
    onSubmit: async ({ value }) => {
      if (saveInFlightRef.current) {
        return;
      }

      const submissionValidation = getExpenseEditorValidationResult(
        { ...value, amount: getExpenseEditorCurrencyAmount(value) },
        {
          isDirty: true,
          mode,
        },
      );

      if (submissionValidation.missingField === "shares") {
        participantPromptRef.current?.focus({ preventScroll: true });
        participantPromptRef.current?.scrollIntoView({ block: "center" });

        return;
      }

      if (submissionValidation.status === "error") {
        setIsValidationDialogOpen(true);

        return;
      }

      if (submissionValidation.status !== "valid" && submissionValidation.status !== "warning") {
        return;
      }

      saveInFlightRef.current = true;

      await Promise.resolve()
        .then(() => onSubmit(getExpenseEditorStoredValues(value, savedValuesRef.current)))
        .finally(() => {
          saveInFlightRef.current = false;
        });
    },
  });

  const formId = useId();

  const handleIncludeAllChange = (include: boolean) => {
    const newShares = { ...form.state.values.shares };

    for (const participant of participants) {
      if (include) {
        if (!newShares[participant.id]) {
          newShares[participant.id] = { type: "divide" as const, value: 1 };
        }
      } else {
        // Remove participant - remove their share
        delete newShares[participant.id];
      }
    }

    form.setFieldValue("shares", newShares);
  };

  const shares = useStore(form.store, (state) => state.values.shares);
  const amount = useStore(form.store, (state) => state.values.amount);
  const originalAmount = useStore(form.store, (state) => state.values.originalAmount);
  const exchangeRate = useStore(form.store, (state) => state.values.exchangeRate);
  const currency = originalAmount?.currency ?? partyCurrency;
  const participantAmount = getExpenseEditorCurrencyAmount({ amount, shares, originalAmount });
  const name = useStore(form.store, (state) => state.values.name);
  const paidBy = useStore(form.store, (state) => state.values.paidBy);
  const photos = useStore(form.store, (state) => state.values.photos);
  const isDirty = useStore(form.store, (state) => state.isDirty);

  const validation = getExpenseEditorValidationResult(
    { amount: participantAmount, name, paidBy, shares, originalAmount, exchangeRate },
    { isDirty, isPrefilled, mode },
  );

  const isReceivingUpdatesRef = useRef(false);
  const focusedFieldRef = useRef<keyof ExpenseEditorFormValues | null>(null);
  const previousValuesRef = useRef(form.store.state.values);

  function createFieldFocusHandlers(field: { name: string; handleBlur: () => void }) {
    return {
      onFocus: () => {
        // SAFETY: Only this form's registered field names are passed to createFieldFocusHandlers.
        focusedFieldRef.current = field.name as keyof ExpenseEditorFormValues;
      },
      onBlur: () => {
        focusedFieldRef.current = null;
        field.handleBlur();
      },
    };
  }

  useImperativeHandle(
    ref,
    () => ({
      setValues: (values) => {
        savedValuesRef.current = values;
        values = getExpenseEditorDraftValues(values);
        isReceivingUpdatesRef.current = true;
        const currentFocusedField = focusedFieldRef.current;

        for (const key in values) {
          const isEditing = key === currentFocusedField || key === activeCalculatorId;

          if (isEditing) {
            // Keep the value the user is typing or calculating instead of the remote one.
            continue;
          }

          // SAFETY: keys comes from this form's values object; Object.keys erases the known form-field key union.
          form.setFieldValue(
            key as keyof ExpenseEditorFormValues,
            values[key as keyof ExpenseEditorFormValues],
          );
          // SAFETY: keys comes from this form's values object; Object.keys erases the known form-field key union.
          void form.validateField(key as keyof ExpenseEditorFormValues, "server");
        }

        isReceivingUpdatesRef.current = false;
      },
    }),
    [activeCalculatorId, form],
  );

  useEffect(() => {
    previousValuesRef.current = form.store.state.values;

    const subscription = form.store.subscribe((currentState) => {
      const previousValues = previousValuesRef.current;
      previousValuesRef.current = currentState.values;

      if (
        previousValues.amount !== currentState.values.amount ||
        previousValues.name !== currentState.values.name ||
        previousValues.paidBy !== currentState.values.paidBy ||
        previousValues.shares !== currentState.values.shares
      ) {
        setIsValidationDialogOpen(false);
      }

      if (isReceivingUpdatesRef.current || !onChange) {
        return;
      }

      onChange(
        getExpenseEditorStoredValues(previousValues, savedValuesRef.current),
        getExpenseEditorStoredValues(currentState.values, savedValuesRef.current),
      );
    });

    return () => subscription.unsubscribe();
  }, [form.store, onChange]);

  return (
    <div className="flex min-h-full flex-col">
      <ExpenseEditorHeader
        submitButton={
          <form.Subscribe selector={(state) => [state.canSubmit, state.isSubmitting]}>
            {([canSubmit, isSubmitting]) =>
              canSubmit ? (
                <Suspense fallback={null}>
                  <IconButton
                    icon="lucide.check"
                    aria-label={isSubmitting ? t`Submitting...` : t`Save`}
                    color="accent"
                    type="submit"
                    form={formId}
                    isDisabled={isSubmitting}
                    className="shrink-0"
                  />
                </Suspense>
              ) : null
            }
          </form.Subscribe>
        }
        title={title}
      />

      <CurrencyContext value={currency}>
        <ExpenseEditorValidationStatus
          isOpen={isValidationDialogOpen}
          onOpenChange={setIsValidationDialogOpen}
          validation={
            invalidCalculatorId && validation.status === "valid"
              ? { ...validation, status: "incomplete" }
              : validation
          }
        />
      </CurrencyContext>

      {/* oxlint-disable react-doctor/tanstack-form-on-submit-requires-prevent-default -- preventDefault runs before the duplicate-submit guard and handleSubmit. */}
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();

          if (invalidCalculatorId || form.state.isSubmitting || saveInFlightRef.current) {
            return;
          }

          void form.handleSubmit();
        }}
        className="container mt-4 flex flex-col px-4"
      >
        <CalculatorValidationContext value={{ invalidCalculatorId, setInvalidCalculatorId }}>
          <CurrencyContext value={partyCurrency}>
            <ExpenseDetailsFields
              activeCalculatorId={activeCalculatorId}
              createFieldFocusHandlers={createFieldFocusHandlers}
              form={form}
              onCloseCalculator={onCloseCalculator}
              onOpenCalculator={onOpenCalculator}
              onViewPhoto={onViewPhoto}
              participants={participants}
              photos={photos}
              shouldAutoFocus={autoFocus}
            />
          </CurrencyContext>
          <CurrencyContext value={currency}>
            {validation.missingField === "shares" && (
              <Alert
                ref={participantPromptRef}
                tabIndex={-1}
                variant="destructive"
                className="mt-4"
              >
                <Icon icon="lucide.circle-alert" />
                <AlertTitle>
                  <Trans>Include at least one person</Trans>
                </AlertTitle>
              </Alert>
            )}
            <ExpenseParticipantsSection
              activeCalculatorId={activeCalculatorId}
              amount={participantAmount}
              calculatorAttachmentPhotoIds={photos}
              onCloseCalculator={onCloseCalculator}
              onIncludeAllChange={handleIncludeAllChange}
              onOpenCalculator={onOpenCalculator}
              onSharesChange={(shares) => form.setFieldValue("shares", shares)}
              participants={participants}
              shares={shares}
            />
          </CurrencyContext>
        </CalculatorValidationContext>

        <div className="h-[calc(4rem+var(--calculator-mobile-scroll-allowance,0px))] shrink-0 transition-[height] duration-200 ease-out md:h-16" />
      </form>
      {/* oxlint-enable react-doctor/tanstack-form-on-submit-requires-prevent-default */}
    </div>
  );
}

function ExpenseEditorHeader({
  submitButton,
  title,
}: {
  submitButton: React.ReactNode;
  title: string;
}) {
  return (
    <div className="mt-safe container flex h-16 items-center px-2">
      <BackButton />
      <h1 className="max-h-12 truncate px-4 text-xl font-medium">{title}</h1>
      <div className="flex-1" />
      {submitButton}
    </div>
  );
}

function ExpenseDetailsFields({
  activeCalculatorId,
  createFieldFocusHandlers,
  form,
  onCloseCalculator,
  onOpenCalculator,
  onViewPhoto,
  participants,
  photos,
  shouldAutoFocus,
}: {
  activeCalculatorId?: string;
  createFieldFocusHandlers: FieldFocusHandlersFactory;
  form: ExpenseEditorFormApi;
  onCloseCalculator?: () => void;
  onOpenCalculator?: (calculatorId: string) => void;
  onViewPhoto?: (index: number) => void;
  participants: PartyParticipant[];
  photos: MediaFile["id"][];
  shouldAutoFocus: boolean;
}) {
  return (
    <div className="grid grid-cols-2 items-end gap-x-2 gap-y-4">
      <div className="col-span-2">
        <form.Field name="photos">
          {(field) => (
            <PhotosField
              form={form}
              value={field.state.value}
              onChange={field.handleChange}
              onViewPhoto={onViewPhoto}
            />
          )}
        </form.Field>
      </div>

      <form.Field
        name="name"
        validators={{
          onChange: ({ value }) => validateExpenseTitle(value),
        }}
      >
        {(field) => (
          <AppTextField
            label={t`Title`}
            minLength={1}
            maxLength={50}
            name={field.name}
            value={field.state.value}
            onChange={field.handleChange}
            errorMessage={field.state.meta.errors?.join(", ")}
            isInvalid={field.state.meta.isTouched && field.state.meta.errors?.length > 0}
            // eslint-disable-next-line jsx-a11y/no-autofocus -- We want to auto focus the title field when creating a new expense
            autoFocus={shouldAutoFocus}
            className="col-span-2"
            data-presence-element-id="title"
            data-presence-offset-top={6}
            data-presence-offset-left={-10}
            {...createFieldFocusHandlers(field)}
          />
        )}
      </form.Field>

      <ExpenseCurrencyFields
        form={form}
        activeCalculatorId={activeCalculatorId}
        onCloseCalculator={onCloseCalculator}
        onOpenCalculator={onOpenCalculator}
        photos={photos}
        createFieldFocusHandlers={createFieldFocusHandlers}
      />

      <form.Field name="paidBy">
        {(field) => (
          <AppSelect<PartyParticipant>
            label={t`Paid by`}
            items={participants}
            onSelectionChange={(value) => {
              if (value) {
                field.handleChange(String(value));
              }
            }}
            selectedKey={field.state.value}
            data-presence-element-id="paidBy"
            data-presence-offset-top={6}
            data-presence-offset-left={-10}
            {...createFieldFocusHandlers(field)}
          >
            {(participant) => (
              <SelectItem key={participant.id} value={participant} textValue={participant.name}>
                {participant.name}
              </SelectItem>
            )}
          </AppSelect>
        )}
      </form.Field>

      <form.Field name="paidAt">
        {(field) => (
          <AppDatePicker<ZonedDateTime>
            label={t`Date`}
            value={fromDate(field.state.value, getLocalTimeZone())}
            granularity="day"
            onChange={(value) => {
              if (value) {
                field.handleChange(value.toDate());
              }
            }}
            data-presence-element-id="paidAt"
            data-presence-offset-top={6}
            data-presence-offset-left={-10}
            {...createFieldFocusHandlers(field)}
          />
        )}
      </form.Field>
    </div>
  );
}

export function ExpenseParticipantsSection({
  activeCalculatorId,
  amount,
  calculatorAttachmentPhotoIds,
  className,
  onCloseCalculator,
  onIncludeAllChange,
  onOpenCalculator,
  onSharesChange,
  participants,
  shares,
}: {
  activeCalculatorId?: string;
  amount: number;
  calculatorAttachmentPhotoIds: MediaFile["id"][];
  className?: string;
  onCloseCalculator?: () => void;
  onIncludeAllChange?: (include: boolean) => void;
  onOpenCalculator?: (calculatorId: string) => void;
  onSharesChange: ParticipantItemProps["onSharesChange"];
  participants: PartyParticipant[];
  shares: ParticipantItemProps["shares"];
}) {
  const currency = use(CurrencyContext);
  const invalidCalculatorId = use(CalculatorValidationContext)?.invalidCalculatorId;
  const [query, setQuery] = useState("");
  const [selectedOnly, setSelectedOnly] = useState(false);
  const { contains } = useFilter({ sensitivity: "base" });
  const participantCount = participants.length;
  const shareCount = participants.filter(({ id }) => shares[id]).length;
  const showFilters = participantCount > 6;
  const search = query.trim();

  const visibleParticipants = showFilters
    ? participants.filter(
        ({ id, name }) =>
          activeCalculatorId === `share-${id}` ||
          ((!selectedOnly || shares[id]) && contains(name, search)),
      )
    : participants;

  return (
    <div className={cn("mt-4 flex flex-col gap-2", className)}>
      {onIncludeAllChange ? (
        <div className="flex items-center justify-between px-4">
          <Checkbox
            isSelected={shareCount === participantCount}
            isIndeterminate={shareCount > 0 && shareCount < participantCount}
            isDisabled={
              invalidCalculatorId?.startsWith("share-") && shareCount === participantCount
            }
            onChange={onIncludeAllChange}
          >
            {showFilters ? t`Include all (${participantCount})` : t`Include all`}
          </Checkbox>
          <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
            {currency}
          </span>
        </div>
      ) : null}

      {showFilters ? (
        <div className="flex flex-wrap items-center gap-2">
          <AppTextField
            type="search"
            aria-label={t`Search participants`}
            placeholder={t`Search participants`}
            className="min-w-40 flex-1 [&_input]:text-base"
            value={query}
            onChange={setQuery}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) event.preventDefault();
            }}
          />
          <Checkbox
            className="min-h-10 px-2"
            isSelected={selectedOnly}
            onChange={setSelectedOnly}
            isDisabled={!selectedOnly && shareCount === 0}
          >
            <Trans>Selected only ({shareCount})</Trans>
          </Checkbox>
        </div>
      ) : null}

      {showFilters && visibleParticipants.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-4">
          <output className="text-sm text-neutral-600 dark:text-neutral-400">
            <Trans>No matching participants</Trans>
          </output>
          <Button
            color="neutral"
            className="w-auto px-4 text-sm"
            onPress={() => {
              setQuery("");
              setSelectedOnly(false);
            }}
          >
            <Trans>Clear filters</Trans>
          </Button>
        </div>
      ) : null}

      <div className="space-y-2">
        {visibleParticipants.map((participant) => (
          <ParticipantItem
            key={participant.id}
            participant={participant}
            amount={amount}
            shares={shares}
            activeCalculatorId={activeCalculatorId}
            calculatorAttachmentPhotoIds={calculatorAttachmentPhotoIds}
            onCloseCalculator={onCloseCalculator}
            onOpenCalculator={onOpenCalculator}
            onSharesChange={onSharesChange}
          />
        ))}
      </div>
    </div>
  );
}

interface ParticipantItemProps {
  amount: number;
  participant: PartyParticipant;
  shares: ExpenseEditorShares;
  activeCalculatorId?: string;
  calculatorAttachmentPhotoIds: MediaFile["id"][];
  onCloseCalculator?: () => void;
  onOpenCalculator?: (calculatorId: string) => void;
  onSharesChange: (shares: Updater<ExpenseEditorShares>) => void;
}

function ParticipantItem({
  amount,
  shares,
  participant,
  activeCalculatorId,
  calculatorAttachmentPhotoIds,
  onCloseCalculator,
  onOpenCalculator,
  onSharesChange,
}: ParticipantItemProps) {
  const invalidCalculatorId = use(CalculatorValidationContext)?.invalidCalculatorId;
  const participantShare = shares[participant.id];

  function updateShares(shares: ExpenseEditorShares) {
    onSharesChange(shares);
  }

  function onShareTypeChange(value: string) {
    const newShares = {
      ...shares,
    };

    // SAFETY: The radio group contains only divide and exact items; its callback widens their values to strings.
    const newType = value as "divide" | "exact";

    if (newType === "exact") {
      const amountsByParticipantId = calculateParticipantUnitAmounts(amount, shares);

      // Set the exact value to the calculated participant's amount
      newShares[participant.id] = {
        type: "exact",
        value: amountsByParticipantId[participant.id],
      };
    } else {
      // When switching to divide, default to 1
      newShares[participant.id] = {
        type: "divide",
        value: 1,
      };
    }

    updateShares(newShares);
  }

  function onSelectParticipant(value: boolean) {
    if (value) {
      // Add participant - give them default share
      const currentShares = shares;
      const newShares = { ...currentShares };
      newShares[participant.id] = {
        type: "divide" as const,
        value: 1,
      };

      updateShares(newShares);
    } else {
      // Remove participant - remove their share
      const currentShares = shares;
      const newShares = { ...currentShares };
      delete newShares[participant.id];
      updateShares(newShares);
    }
  }

  function onIncrementSharesPress() {
    if (!participantShare || participantShare.type !== "divide") {
      return;
    }

    const newShares = {
      ...shares,
    };

    newShares[participant.id] = {
      type: "divide",
      value: Math.min(participantShare.value + 1, 99),
    };
    updateShares(newShares);
  }

  function onDecrementSharesPress() {
    if (!participantShare || participantShare.type !== "divide") {
      return;
    }

    const newShares = {
      ...shares,
    };

    newShares[participant.id] = {
      type: "divide",
      value: Math.max(participantShare.value - 1, 0),
    };
    updateShares(newShares);
  }

  function onExactAmountChange(value: number) {
    const newShares = {
      ...shares,
    };

    newShares[participant.id] = {
      type: "exact",
      value: convertToUnits(value || 0),
    };
    updateShares(newShares);
  }

  const currentShareType = participantShare?.type || "divide";
  const participantName = participant.name;

  return (
    <div
      data-presence-element-id={`participant-${participant.id}`}
      className="surface grid h-12 grid-cols-[minmax(0,1fr)_auto] items-center justify-between rounded-2xl pr-3"
    >
      <div className="flex h-full items-center gap-3">
        <Checkbox
          isSelected={!!shares[participant.id]}
          isDisabled={invalidCalculatorId === `share-${participant.id}`}
          onChange={onSelectParticipant}
          className="h-full flex-1 pl-4"
        >
          {participant.name}
        </Checkbox>
      </div>

      {shares[participant.id] && (
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-1 items-center justify-center gap-1">
            {participantShare.type === "divide" ? (
              <>
                <IconButton
                  icon="lucide.minus"
                  aria-label={t({ message: `Decrease shares for ${participantName}` })}
                  className="h-7 w-7"
                  iconClassName="size-3.5"
                  onPress={onDecrementSharesPress}
                  color="neutral"
                />
                <AppNumberField
                  className="h-7 w-7 shrink-0"
                  inputClassName="h-7 px-0 text-center"
                  value={participantShare.value}
                  maxValue={99}
                  minValue={0}
                  step={1}
                  inputMode="numeric"
                  onFocus={(event) => {
                    // Select all text
                    const input = event.currentTarget;

                    if (input instanceof HTMLInputElement) input.select();
                  }}
                  onChange={(value) => {
                    const newShares = {
                      ...shares,
                    };

                    newShares[participant.id] = {
                      type: "divide",
                      value,
                    };

                    updateShares(newShares);
                  }}
                  aria-label={t({ message: `Shares for ${participantName}` })}
                />
                <IconButton
                  icon="lucide.plus"
                  aria-label={t({ message: `Increase shares for ${participantName}` })}
                  className="h-7 w-7"
                  iconClassName="size-3.5"
                  onPress={onIncrementSharesPress}
                  color="neutral"
                />
              </>
            ) : (
              <TooltipTrigger>
                <IconButton
                  color="neutral"
                  icon="lucide.split"
                  aria-label={t`Switch to fractional split`}
                  onPress={() => {
                    onShareTypeChange("divide");
                  }}
                  className="h-7 w-7"
                  iconClassName="size-3.5"
                />

                <Tooltip>
                  {currentShareType === "divide"
                    ? t`Switch to a set amount`
                    : t`Switch to fractional split`}
                </Tooltip>
              </TooltipTrigger>
            )}
          </div>

          <ParticipantSplitAmountField
            amount={amount}
            shares={shares}
            participantId={participant.id}
            activeCalculatorId={activeCalculatorId}
            calculatorAttachmentPhotoIds={calculatorAttachmentPhotoIds}
            onCloseCalculator={onCloseCalculator}
            onOpenCalculator={onOpenCalculator}
            onChange={onExactAmountChange}
            onRevert={() => {
              // Restore the original split type and weight as well as its displayed amount.
              onSharesChange((current) =>
                current[participant.id] === participantShare
                  ? current
                  : {
                      ...current,
                      [participant.id]: participantShare,
                    },
              );
            }}
            aria-label={t({ message: `Amount for ${participantName}` })}
          />
        </div>
      )}
    </div>
  );
}

interface ParticipantSplitAmountFieldProps {
  onRevert: () => void;
  amount: number;
  shares: ExpenseEditorShares;
  participantId: ExpenseUser;
  activeCalculatorId?: string;
  calculatorAttachmentPhotoIds: MediaFile["id"][];
  onCloseCalculator?: () => void;
  onOpenCalculator?: (calculatorId: string) => void;
  onChange: (value: number) => void;
  "aria-label"?: string;
}

function ParticipantSplitAmountField({
  onRevert,
  amount,
  shares,
  participantId,
  activeCalculatorId,
  calculatorAttachmentPhotoIds,
  onCloseCalculator,
  onOpenCalculator,
  onChange,
  "aria-label": ariaLabel,
}: ParticipantSplitAmountFieldProps) {
  const amountsByParticipantId = calculateParticipantUnitAmounts(amount, shares);
  const participantAmount = amountsByParticipantId[participantId];

  return (
    <CurrencyField
      calculatorId={`share-${participantId}`}
      onRevert={onRevert}
      calculatorAttachmentPhotoIds={calculatorAttachmentPhotoIds}
      activeCalculatorId={activeCalculatorId}
      onCloseCalculator={onCloseCalculator}
      onOpenCalculator={onOpenCalculator}
      value={participantAmount / 100}
      minValue={0}
      onChange={onChange}
      className="w-20"
      inputClassName="h-7 rounded-lg px-2 text-right"
      aria-label={ariaLabel}
      data-presence-proxy-element-id={`participant-${participantId}`}
    />
  );
}

function calculateParticipantUnitAmounts(
  amount: number,
  shares: Record<ExpenseUser, { type: "divide" | "exact"; value: number }>,
) {
  return getExpenseEditorUnitShares(amount, shares);
}

interface PhotosFieldProps {
  form: ExpenseEditorFormApi;
  value: MediaFile["id"][];
  onChange: (updater: Updater<MediaFile["id"][]>) => void;
  onViewPhoto?: (index: number) => void;
}

function PhotosField({ form, value, onChange, onViewPhoto }: PhotosFieldProps) {
  const { party } = useCurrentParty();
  const session = useAppSession();
  const userId = session.data?.user.id;
  const isBoosted = Object.keys(party.boost ?? {}).length > 0;

  const currency =
    useStore(form.store, (state) => state.values.originalAmount?.currency) ?? party.currency;

  return (
    <ReceiptPhotosField
      key={JSON.stringify([party.id, userId, isBoosted, party.currency, currency])}
      form={form}
      value={value}
      onChange={onChange}
      onViewPhoto={onViewPhoto}
      partyId={party.id}
      partyCurrency={party.currency}
      userId={userId}
      isBoosted={isBoosted}
    />
  );
}

function ReceiptPhotosField({
  form,
  value,
  onChange,
  onViewPhoto,
  partyId,
  partyCurrency,
  userId,
  isBoosted,
}: PhotosFieldProps & {
  partyId: string;
  partyCurrency: CurrencyCode;
  userId: string | undefined;
  isBoosted: boolean;
}) {
  const rates = useExchangeRates(partyCurrency);

  const current = useStore(form.store, (state) =>
    getReceiptDraftValues(state.values, partyCurrency),
  );

  const { analyze, result, suggestions, dismiss, scanningPhotoIds } = useReceiptSuggestions({
    partyId,
    userId,
    isBoosted,
    partyCurrency,
    current,
    photoIds: value,
    getValues: () => getReceiptDraftValues(form.state.values, partyCurrency),
    getPhotoIds: () => form.state.values.photos,
  });

  return (
    <>
      <div
        className="no-scrollbar -my-4 flex gap-4 overflow-x-auto py-4"
        onWheel={(e) => {
          // Translate scroll Y to X smoothly
          e.currentTarget.scrollLeft += e.deltaY;
        }}
      >
        {value.length === 0 ? (
          <div className="surface flex h-32 w-32 flex-col items-center justify-center rounded-2xl p-4 text-neutral-600 dark:text-neutral-400">
            <span className="text-center text-sm">
              <Trans>Upload or capture an image of your receipt</Trans>
            </span>
          </div>
        ) : null}

        {value.map((photoId, index) => (
          <div key={photoId} className="relative isolate shrink-0">
            <Suspense fallback={<Skeleton className="h-32 w-32 rounded-2xl" />}>
              <CurrentPhoto
                key={photoId}
                photoId={photoId}
                onRemove={() => {
                  onChange((prevPhotos) => prevPhotos.filter((current) => current !== photoId));
                  trackEvent("receipt_attachment_removed");
                }}
                onViewPhoto={onViewPhoto ? () => onViewPhoto(index) : undefined}
              />
            </Suspense>
            {scanningPhotoIds.includes(photoId) ? (
              <div
                aria-hidden="true"
                className="receipt-scan-border pointer-events-none absolute inset-0 overflow-hidden rounded-2xl"
              />
            ) : null}
          </div>
        ))}
        <AddPhotoButton
          onPhoto={(photo, images) => {
            onChange((prevPhotos) => [...prevPhotos, ...photo]);
            analyze(images);
          }}
        />
      </div>
      {result && suggestions ? (
        <ReceiptSuggestionsSheet
          key={result.photoId}
          receipt={result.receipt}
          suggestions={suggestions}
          onDiscard={() => dismiss(false)}
          onAccept={(values) => {
            const applied = applyReceiptSuggestions(form, {
              receipt: result.receipt,
              baseline: result.baseline,
              partyCurrency,
              rates,
              selected: values,
            });

            dismiss(applied);
          }}
        />
      ) : null}
    </>
  );
}

interface AddPhotoButtonProps {
  onPhoto: (photos: MediaFile["id"][], images: ReceiptImage[]) => void;
}

function AddPhotoButton({ onPhoto }: AddPhotoButtonProps) {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const { createMediaFile } = useMediaFileActions();

  async function addPhotoFiles(files: Blob[]) {
    if (files.length === 0) {
      return;
    }

    const toastId: string | number = toast.loading(t`Uploading...`);

    try {
      const photos = await Promise.all(
        files.map(async (blob) => {
          const [mediaFileId, handle] = await createMediaFile(
            blob,
            {},
            compressionPresets.balanced,
          );

          const media = handle.doc();

          return {
            photoId: mediaFileId,
            image: `data:${media.metadata.mimeType ?? blob.type};base64,${media.encodedBlob.toString()}`,
          };
        }),
      );

      onPhoto(
        photos.map((photo) => photo.photoId),
        photos,
      );
      trackEvent("receipt_attachments_added");

      toast.dismiss(toastId);
    } catch (error) {
      logger.error("Failed to upload expense attachment", {
        error,
        ...(error instanceof ImageProcessingError ? error.diagnostics : undefined),
      });
      toast.error(getImageUploadErrorMessage(error) ?? t`Failed to upload, please try again`, {
        id: toastId,
      });
    }
  }

  async function onFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    await addPhotoFiles(Array.from(event.target.files ?? []));

    // Reset the input value to allow the user to add more photos
    event.target.value = "";
  }

  async function openCamera() {
    if (!shouldUseNativeCameraCapture()) {
      cameraInputRef.current?.click();

      return;
    }

    let file: File;

    try {
      file = await getNativeCameraCaptureFile();
    } catch (error) {
      if (!isNativeCameraCancel(error)) {
        logger.error("Failed to capture expense attachment", { error });
        toast.error(t`Failed to access camera`);
      }

      return;
    }

    await addPhotoFiles([file]);
  }

  function openGallery() {
    galleryInputRef.current?.click();
  }

  return (
    <div className="flex h-32 w-max shrink-0 flex-col gap-2">
      <TileButton
        onPress={() => void openCamera()}
        className="flex-1 flex-col gap-1.5 px-3 text-xs"
      >
        <Icon icon="lucide.camera" className="h-5 w-5" />
        <Trans>Take photo</Trans>
      </TileButton>

      <TileButton onPress={openGallery} className="flex-1 flex-col gap-1.5 px-3 text-xs">
        <Icon icon="lucide.image-up" className="h-5 w-5" />
        <Trans>Upload photo</Trans>
      </TileButton>

      <input
        type="file"
        aria-label={t`Take photo`}
        className="sr-only"
        accept={imageCaptureAccept}
        capture="environment"
        multiple={false}
        onChange={(event) => void onFileChange(event)}
        ref={cameraInputRef}
        hidden={true}
      />

      <input
        type="file"
        aria-label={t`Upload photo`}
        className="sr-only"
        accept={imageUploadAccept}
        multiple={true}
        onChange={(event) => void onFileChange(event)}
        ref={galleryInputRef}
        hidden={true}
      />
    </div>
  );
}

interface CurrentPhotoProps {
  photoId: string;
  onRemove: () => void;
  onViewPhoto?: () => void;
}

function CurrentPhoto({ photoId, onRemove, onViewPhoto }: CurrentPhotoProps) {
  const { url } = useMediaFile(photoId);
  const { open } = use(MediaGalleryContext);

  function handleViewPhoto() {
    if (onViewPhoto) {
      onViewPhoto();
    } else {
      // Fall back to context-based gallery for routes that don't use route-based gallery
      open({ items: [{ src: url }], index: 0 });
    }
  }

  return (
    <div className="relative shrink-0">
      <RowButton
        aria-label={t`View photo`}
        className="w-auto rounded-2xl"
        onContextMenu={(e) => e.preventDefault()}
        onPress={handleViewPhoto}
      >
        <img src={url} className="block h-32 w-32 rounded-2xl object-cover" alt="" />
      </RowButton>
      <IconButton
        icon="lucide.x"
        color="raised"
        className="absolute -top-2 -right-2 z-10 size-6"
        iconClassName="size-4"
        onPress={onRemove}
        aria-label={t`Remove photo`}
      />
    </div>
  );
}
