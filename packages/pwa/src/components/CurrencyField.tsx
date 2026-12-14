import { AppCurrencyField } from "@trizum/ui/fields/TextField";
import React, { use, useEffect, useLayoutEffect, useRef, useState } from "react";
import { CalculatorValidationContext } from "./CalculatorValidationContext";
import { CurrencyContext } from "./CurrencyContext";
import { useCalculatorMode } from "#src/hooks/useCalculatorMode.ts";
import { CalculatorToolbar } from "./CalculatorToolbar";
import {
  allowCalculatorAutoOpenForUserInteraction,
  isCalculatorAutoOpenSuppressed,
  suppressCalculatorAutoOpen,
} from "./calculatorAutoOpenSuppression.ts";
import { cn } from "@trizum/ui/utils";
import { getPresenceElementIdFromTarget } from "./presencePosition.ts";
import type { MediaFile } from "#src/models/media.ts";
import { clampCurrencyValue } from "@trizum/ui/fields/currencyValue";

type CalculatorFieldProps = React.ComponentProps<typeof AppCurrencyField> & {
  calculatorAttachmentPhotoIds?: MediaFile["id"][];
  calculatorId?: string;
  activeCalculatorId?: string;
  onOpenCalculator?: (calculatorId: string) => void;
  onCloseCalculator?: () => void;
  onRevert?: () => void;
};

export type CurrencyFieldProps = Omit<CalculatorFieldProps, "currency">;

type CurrencyFieldCalculatorState = {
  requestId: number;
  isClosedFromCalculator: boolean;
  isClosingFromRouteChange: boolean;
};

function getCalculatorFieldLabel(props: React.ComponentProps<typeof AppCurrencyField>) {
  const ariaLabel = props["aria-label"];

  return props.label || ariaLabel;
}

function blurFocusedCalculatorField() {
  const activeElement = document.activeElement;

  if (activeElement instanceof HTMLElement && activeElement !== document.body) {
    activeElement.blur();
  }
}

/**
 * An amount field in the party's currency, from `CurrencyContext`. It is edited only through the
 * calculator.
 */
export function CurrencyField(props: CurrencyFieldProps) {
  const currency = use(CurrencyContext);

  return <CalculatorField {...props} currency={currency} />;
}

/**
 * A number field edited only through the calculator: focusing or tapping it opens the calculator,
 * and the native keyboard and text selection never show. With a `currency`, results round to its
 * decimals; without one, as for an exchange rate, they keep every decimal.
 */
export function CalculatorField({
  calculatorAttachmentPhotoIds,
  calculatorId,
  activeCalculatorId,
  onOpenCalculator,
  onCloseCalculator,
  onRevert,
  ...props
}: CalculatorFieldProps) {
  if (props.isReadOnly || props.isDisabled) {
    return <AppCurrencyField {...props} />;
  }

  return (
    <EditableCalculatorField
      {...props}
      calculatorAttachmentPhotoIds={calculatorAttachmentPhotoIds}
      calculatorId={calculatorId}
      activeCalculatorId={activeCalculatorId}
      onOpenCalculator={onOpenCalculator}
      onCloseCalculator={onCloseCalculator}
      onRevert={onRevert}
    />
  );
}

/* eslint-disable react-doctor/no-adjust-state-on-prop-change, react-doctor/no-cascading-set-state, react-doctor/no-chain-state-updates, react-doctor/no-event-handler -- Browser back/forward changes route calculator state outside press handlers. */
// SAFETY: This captured DOM pointer event targets a node inside or outside the field container.
// SAFETY: This captured DOM focus event targets a node inside or outside the field container.
function useCurrencyFieldCalculator({
  activeCalculatorId,
  calculatorId,
  fieldProps,
  onCloseCalculator,
  onRevert,
  onMouseDownCapture,
  onOpenCalculator,
  onPointerDownCapture,
}: {
  activeCalculatorId?: string;
  calculatorId?: string;
  fieldProps: React.ComponentProps<typeof AppCurrencyField>;
  onCloseCalculator?: () => void;
  onRevert?: () => void;
  onMouseDownCapture?: React.MouseEventHandler<HTMLDivElement>;
  onOpenCalculator?: (calculatorId: string) => void;
  onPointerDownCapture?: React.PointerEventHandler<HTMLDivElement>;
}) {
  // SAFETY: React Aria forwards these optional data attributes; the calculator reads only the string presence IDs set by its caller.
  const configuredPresenceElementId =
    (fieldProps as { "data-presence-element-id"?: string })["data-presence-element-id"] ??
    (fieldProps as { "data-presence-proxy-element-id"?: string })["data-presence-proxy-element-id"];

  const fieldContainerRef = useRef<HTMLDivElement>(null);
  const isClosingFromCalculatorRef = useRef(false);
  const pendingRouteOpenCalculatorIdRef = useRef<string | null>(null);
  const scheduledOpenTimeoutRef = useRef<number | null>(null);

  const [calculatorPresenceElementId, setCalculatorPresenceElementId] = useState(
    configuredPresenceElementId ?? null,
  );

  const [calculatorCloseState, setCalculatorCloseState] = useState<CurrencyFieldCalculatorState>({
    requestId: 0,
    isClosedFromCalculator: false,
    isClosingFromRouteChange: false,
  });

  const { requestId, isClosedFromCalculator, isClosingFromRouteChange } = calculatorCloseState;

  const [state, actions] = useCalculatorMode({
    value: clampCurrencyValue(fieldProps.value ?? 0, fieldProps.minValue),
    onChange: (value) => fieldProps.onChange?.(clampCurrencyValue(value, fieldProps.minValue)),
    currency: fieldProps.currency,
    onRevert,
  });

  const calculatorFieldId =
    calculatorId ?? configuredPresenceElementId ?? fieldProps.name ?? "currency";

  const isRouteControlled =
    activeCalculatorId !== undefined ||
    onOpenCalculator !== undefined ||
    onCloseCalculator !== undefined;

  const isCalculatorRouteActive = isRouteControlled && activeCalculatorId === calculatorFieldId;

  const isRouteClosePending =
    isRouteControlled &&
    activeCalculatorId === undefined &&
    state.isActive &&
    !isClosedFromCalculator;

  const shouldRenderCalculator = isRouteControlled
    ? state.isActive &&
      !isClosedFromCalculator &&
      (isCalculatorRouteActive || isClosingFromRouteChange || isRouteClosePending)
    : state.isActive;

  const isCalculatorActive = isRouteControlled
    ? !isClosedFromCalculator &&
      (isCalculatorRouteActive || isClosingFromRouteChange || isRouteClosePending)
    : state.isActive;

  const fieldLabel = getCalculatorFieldLabel(fieldProps);

  const validation = use(CalculatorValidationContext);
  const setInvalidCalculatorId = validation?.setInvalidCalculatorId;

  useLayoutEffect(() => {
    if (!state.isInvalid || !setInvalidCalculatorId) return;

    setInvalidCalculatorId(calculatorFieldId);

    return () => setInvalidCalculatorId(undefined);
  }, [calculatorFieldId, setInvalidCalculatorId, state.isInvalid]);

  // The read-only input is excluded from native validation. Guard its own form,
  // including submits from a keyboard or a Save button outside the form.
  useLayoutEffect(() => {
    if (!state.isInvalid) {
      return;
    }

    const form = fieldContainerRef.current?.closest("form");

    function preventInvalidSubmit(event: SubmitEvent) {
      event.preventDefault();
      event.stopPropagation();
      actions.commit();
    }

    form?.addEventListener("submit", preventInvalidSubmit);

    return () => form?.removeEventListener("submit", preventInvalidSubmit);
  }, [actions, state.isInvalid]);

  useEffect(() => {
    if (!isRouteControlled) {
      return;
    }

    if (
      activeCalculatorId === undefined &&
      !state.isActive &&
      isClosedFromCalculator &&
      isClosingFromCalculatorRef.current
    ) {
      isClosingFromCalculatorRef.current = false;
      setCalculatorCloseState((currentState) => ({
        ...currentState,
        isClosedFromCalculator: false,
      }));

      return;
    }

    if (activeCalculatorId === calculatorFieldId) {
      pendingRouteOpenCalculatorIdRef.current = null;

      if (state.isActive || isClosedFromCalculator || isClosingFromCalculatorRef.current) {
        return;
      }

      isClosingFromCalculatorRef.current = false;
      setCalculatorPresenceElementId(
        configuredPresenceElementId ?? getPresenceElementIdFromTarget(fieldContainerRef.current),
      );
      actions.activate({ selectAll: true });

      return;
    }

    if (activeCalculatorId !== calculatorFieldId && state.isActive) {
      if (activeCalculatorId === undefined) {
        if (pendingRouteOpenCalculatorIdRef.current === calculatorFieldId) {
          return;
        }

        if (isClosingFromCalculatorRef.current) {
          blurFocusedCalculatorField();
          actions.deactivate();
          setCalculatorCloseState((currentState) => ({
            ...currentState,
            isClosedFromCalculator: true,
            isClosingFromRouteChange: false,
          }));
        } else if (!isClosingFromRouteChange) {
          suppressCalculatorAutoOpen();
          blurFocusedCalculatorField();
          window.requestAnimationFrame(blurFocusedCalculatorField);
          setCalculatorCloseState((currentState) => ({
            requestId: currentState.requestId + 1,
            isClosedFromCalculator: false,
            isClosingFromRouteChange: true,
          }));
        }

        return;
      }

      pendingRouteOpenCalculatorIdRef.current = null;
      setCalculatorCloseState((currentState) => ({
        ...currentState,
        isClosedFromCalculator: false,
        isClosingFromRouteChange: false,
      }));
      blurFocusedCalculatorField();
      actions.deactivate();
    }
  }, [
    actions,
    activeCalculatorId,
    calculatorFieldId,
    configuredPresenceElementId,
    isClosedFromCalculator,
    isClosingFromRouteChange,
    isRouteControlled,
    state.isActive,
  ]);

  function clearScheduledOpenCalculator() {
    if (scheduledOpenTimeoutRef.current === null) {
      return;
    }

    window.clearTimeout(scheduledOpenTimeoutRef.current);
    scheduledOpenTimeoutRef.current = null;
  }

  function openCalculator() {
    clearScheduledOpenCalculator();

    // Tab can still move focus. Replacing the calculator route would discard the pending edit.
    if (validation?.invalidCalculatorId) return;

    pendingRouteOpenCalculatorIdRef.current = calculatorFieldId;
    setCalculatorPresenceElementId(
      configuredPresenceElementId ?? getPresenceElementIdFromTarget(fieldContainerRef.current),
    );
    isClosingFromCalculatorRef.current = false;
    setCalculatorCloseState((currentState) => ({
      ...currentState,
      isClosedFromCalculator: false,
      isClosingFromRouteChange: false,
    }));
    actions.activate({ selectAll: true });
    onOpenCalculator?.(calculatorFieldId);
  }

  function closeCalculator({ suppressAutoOpen = false }: { suppressAutoOpen?: boolean } = {}) {
    const shouldCloseRoute = !isClosingFromRouteChange;
    pendingRouteOpenCalculatorIdRef.current = null;

    if (shouldCloseRoute) {
      isClosingFromCalculatorRef.current = true;
    }

    if (suppressAutoOpen) {
      suppressCalculatorAutoOpen();
    }

    setCalculatorCloseState((currentState) => ({
      ...currentState,
      isClosedFromCalculator: shouldCloseRoute || currentState.isClosedFromCalculator,
      isClosingFromRouteChange: false,
    }));
    blurFocusedCalculatorField();
    window.requestAnimationFrame(blurFocusedCalculatorField);

    if (shouldCloseRoute) {
      const closeRouteCalculator = onCloseCalculator;
      window.requestAnimationFrame(() => closeRouteCalculator?.());
    }
  }

  function commitCalculator() {
    if (actions.commit()) {
      closeCalculator({ suppressAutoOpen: true });
    }
  }

  function dismissCalculator() {
    actions.cancel();
    closeCalculator({ suppressAutoOpen: true });
  }

  function handleFocus(event: React.FocusEvent<HTMLInputElement>) {
    fieldProps.onFocus?.(event);

    if (!isCalculatorActive && !isCalculatorAutoOpenSuppressed()) {
      openCalculator();
    }
  }

  function openCalculatorFromUserInteraction() {
    allowCalculatorAutoOpenForUserInteraction();

    const hasActiveCalculatorRoute = new URLSearchParams(window.location.search).has("calculator");

    if (
      isRouteControlled &&
      !hasActiveCalculatorRoute &&
      !isCalculatorActive &&
      !isCalculatorAutoOpenSuppressed()
    ) {
      openCalculator();
    } else if (!isRouteControlled && !isCalculatorActive && !isCalculatorAutoOpenSuppressed()) {
      openCalculator();
    }
  }

  function scheduleOpenCalculatorFromUserInteraction() {
    allowCalculatorAutoOpenForUserInteraction();
    clearScheduledOpenCalculator();
    scheduledOpenTimeoutRef.current = window.setTimeout(() => {
      scheduledOpenTimeoutRef.current = null;
      openCalculatorFromUserInteraction();
    }, 0);
  }

  function handlePointerDownCapture(event: React.PointerEvent<HTMLDivElement>) {
    if (fieldContainerRef.current?.contains(event.target as Node)) {
      scheduleOpenCalculatorFromUserInteraction();
    }

    onPointerDownCapture?.(event);
  }

  function handleMouseDownCapture(event: React.MouseEvent<HTMLDivElement>) {
    if (fieldContainerRef.current?.contains(event.target as Node)) {
      scheduleOpenCalculatorFromUserInteraction();
    }

    onMouseDownCapture?.(event);
  }

  useEffect(() => {
    const fieldContainer = fieldContainerRef.current;

    if (!fieldContainer) {
      return;
    }

    function handleNativePointerStart() {
      scheduleOpenCalculatorFromUserInteraction();
    }

    fieldContainer.addEventListener("pointerdown", handleNativePointerStart, { capture: true });
    fieldContainer.addEventListener("mousedown", handleNativePointerStart, { capture: true });

    return () => {
      fieldContainer.removeEventListener("pointerdown", handleNativePointerStart, {
        capture: true,
      });
      fieldContainer.removeEventListener("mousedown", handleNativePointerStart, { capture: true });
    };
  });

  useEffect(() => clearScheduledOpenCalculator, []);

  return {
    actions,
    calculatorPresenceElementId,
    commitCalculator,
    configuredPresenceElementId,
    dismissCalculator,
    fieldContainerRef,
    fieldLabel,
    handleFocus,
    handleMouseDownCapture,
    handlePointerDownCapture,
    isCalculatorActive,
    requestId,
    shouldRenderCalculator,
    state,
  };
}
/* eslint-enable react-doctor/no-adjust-state-on-prop-change, react-doctor/no-cascading-set-state, react-doctor/no-chain-state-updates, react-doctor/no-event-handler */

function EditableCalculatorField({
  calculatorAttachmentPhotoIds,
  calculatorId,
  activeCalculatorId,
  onOpenCalculator,
  onCloseCalculator,
  onRevert,
  onPointerDownCapture,
  onMouseDownCapture,
  ...props
}: CalculatorFieldProps) {
  const {
    actions,
    calculatorPresenceElementId,
    commitCalculator,
    configuredPresenceElementId,
    dismissCalculator,
    fieldContainerRef,
    fieldLabel,
    handleFocus,
    handleMouseDownCapture,
    handlePointerDownCapture,
    isCalculatorActive,
    requestId,
    shouldRenderCalculator,
    state,
  } = useCurrencyFieldCalculator({
    activeCalculatorId,
    calculatorId,
    fieldProps: props,
    onCloseCalculator,
    onRevert,
    onMouseDownCapture,
    onOpenCalculator,
    onPointerDownCapture,
  });

  return (
    <div
      ref={fieldContainerRef}
      onPointerDownCapture={handlePointerDownCapture}
      onMouseDownCapture={handleMouseDownCapture}
    >
      <AppCurrencyField
        {...props}
        isInvalid={state.isInvalid ? state.showError : props.isInvalid}
        errorMessage={state.isInvalid ? undefined : props.errorMessage}
        inputMode="none"
        isReadOnly
        onFocus={handleFocus}
        inputClassName={cn(
          "cursor-pointer caret-transparent select-none",
          props.inputClassName,
          isCalculatorActive && "ring-2 ring-accent-500 dark:ring-accent-400",
        )}
      />

      {shouldRenderCalculator && (
        <CalculatorToolbar
          expression={state.expression}
          isInvalid={state.isInvalid}
          showError={state.showError}
          cursorPosition={state.cursorPosition}
          selectionRange={state.selectionRange}
          onInsert={actions.insertAtCursor}
          onBackspace={actions.backspace}
          onMoveCursor={actions.moveCursor}
          onSetCursorPosition={actions.setCursorPosition}
          onCommit={commitCalculator}
          onClear={actions.clear}
          onDismiss={dismissCalculator}
          closeRequestId={requestId}
          attachmentPhotoIds={calculatorAttachmentPhotoIds}
          fieldContainerRef={fieldContainerRef}
          presenceElementId={calculatorPresenceElementId ?? configuredPresenceElementId}
          previewValue={state.previewValue}
          currency={props.currency}
          dismissOnOutsideInteraction
          fieldLabel={fieldLabel}
        />
      )}
    </div>
  );
}
