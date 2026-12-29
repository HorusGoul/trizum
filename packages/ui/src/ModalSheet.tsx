import {
  DismissButton,
  FocusScope,
  mergeProps,
  OverlayProvider,
  useDialog,
  useModal,
  useOverlay,
  useUNSAFE_PortalContext,
} from "react-aria";
import {
  Button as AriaButton,
  composeRenderProps,
  Heading,
  type ButtonProps as AriaButtonProps,
  type ButtonRenderProps,
  type HeadingProps,
} from "react-aria-components";
import { Sheet, type SheetProps } from "react-modal-sheet";
import {
  createContext,
  type ComponentProps,
  type ComponentPropsWithoutRef,
  type ReactNode,
  type RefObject,
  use,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { sheetTweenConfig } from "./sheetMotion.js";
import { SheetSurface } from "./SheetSurface.js";
import { Icon, type IconProps } from "./Icon.js";
import { Checkbox } from "./Checkbox.js";
import { ModalSheetNavigationContext, type ModalSheetBackGesture } from "./modalSheetNavigation.js";
import { rowClassName } from "./Row.styles.js";
import { useSheetBackGesture, type SheetPosition } from "./sheetBackGesture.js";
import { cn, type ClassName } from "./utils.js";

interface ModalSheetContextValue {
  expandOnScroll: boolean;
  descriptionId: string;
  setHasDescription: (hasDescription: boolean) => void;
  setHasTitle: (hasTitle: boolean) => void;
  titleId: string;
}

const ModalSheetContext = createContext<ModalSheetContextValue | null>(null);

interface ModalSheetProps extends Omit<
  SheetProps,
  "children" | "className" | "isOpen" | "onClose" | "onContextMenu" | "unstyled"
> {
  "aria-label"?: string;
  children: ReactNode;
  className?: ClassName;
  /** Use the first part of the body scroll to grow from 65% to full height. */
  expandOnScroll?: boolean;
  isDismissable?: boolean;
  isOpen: boolean;
  onContextMenu?: ComponentPropsWithoutRef<"div">["onContextMenu"];
  onOpenChange?: (isOpen: boolean) => void;
  overlayClassName?: ClassName;
}

export function ModalSheet({
  "aria-label": ariaLabel,
  children,
  className,
  detent = "content",
  disableDismiss,
  dragCloseThreshold,
  expandOnScroll = false,
  isDismissable = true,
  isOpen,
  onContextMenu,
  onDragStart,
  onOpenChange,
  onOpenEnd,
  overlayClassName,
  ...props
}: ModalSheetProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const expands = expandOnScroll && detent === "content";
  const [visibleFraction, setVisibleFraction] = useState(1);

  // The library measures the whole scrollport. Only the visible panel
  // should count toward its dismissal threshold, frozen at drag start.
  const startDrag: NonNullable<SheetProps["onDragStart"]> = (event, info) => {
    const frame = frameRef.current?.getBoundingClientRect();
    const panel = containerRef.current?.getBoundingClientRect();

    if (frame?.height && panel) {
      const visible = frame.bottom - Math.max(frame.top, panel.top);
      setVisibleFraction(Math.max(0, visible) / frame.height);
    }

    onDragStart?.(event, info);
  };

  const close = () => {
    onOpenChange?.(false);
  };

  function takeFocus() {
    // The dialog cannot be focused while the sheet is still hidden for its entrance,
    // so a sheet opened from the keyboard would otherwise leave focus behind it.
    const container = containerRef.current;

    if (container && !container.contains(container.ownerDocument.activeElement)) {
      container.focus({ preventScroll: true });
    }
  }

  const sheet = useRef<SheetPosition>(null);
  // Mount where the surrounding overlays mount (a screen's own layer), not always <body>.
  const { getContainer } = useUNSAFE_PortalContext();

  // A back gesture drags the sheet down before it commits. A locked sheet only gives a little.
  const backGesture = useSheetBackGesture(sheet, isDismissable ? 1 : 0.06);

  return (
    <>
      <SheetBackNavigation
        isOpen={isOpen}
        isDismissable={isDismissable}
        onOpenChange={onOpenChange}
        backGesture={backGesture}
      />
      <Sheet
        // Keep focus changes from scrolling the overlay into the overdrag fill.
        className="overflow-clip!"
        disableDismiss={disableDismiss ?? !isDismissable}
        detent={detent}
        dragCloseThreshold={
          expands ? (dragCloseThreshold ?? 0.6) * visibleFraction : dragCloseThreshold
        }
        onDragStart={expands ? startDrag : onDragStart}
        isOpen={isOpen}
        onClose={close}
        onOpenEnd={() => {
          takeFocus();
          onOpenEnd?.();
        }}
        mountPoint={getContainer?.() ?? undefined}
        style={{ zIndex: 50 }}
        unstyled
        tweenConfig={sheetTweenConfig}
        {...props}
      >
        <OverlayProvider>
          <FocusScope contain restoreFocus>
            <SheetPositionBridge
              onPosition={(position) => {
                sheet.current = position;
              }}
            />
            <AccessibleSheetContainer
              ariaLabel={ariaLabel}
              className={className}
              close={close}
              containerRef={containerRef}
              expandOnScroll={expands}
              frameRef={frameRef}
              animateResize={detent === "content" && !props.prefersReducedMotion}
              isDismissable={isDismissable}
              isOpen={isOpen}
            >
              {children}
            </AccessibleSheetContainer>
          </FocusScope>

          <Sheet.Backdrop
            className={cn("bg-black/40 backdrop-blur-[2px] dark:bg-black/60", overlayClassName)}
            onContextMenu={(event) => {
              onContextMenu?.(event);
              event.preventDefault();
            }}
            onTap={isDismissable ? close : undefined}
          />
        </OverlayProvider>
      </Sheet>
    </>
  );
}

/** Hands the sheet's own position out of its tree, so a back gesture can drag it. */
function SheetPositionBridge({
  onPosition,
}: {
  onPosition: (position: SheetPosition | null) => void;
}) {
  const { y, height } = Sheet.useContext();

  useEffect(() => {
    onPosition({ y, height });

    return () => onPosition(null);
  }, [onPosition, y, height]);

  return null;
}

// This sibling registers before the portal subtree, including initially open nested sheets.
function SheetBackNavigation({
  isOpen,
  isDismissable,
  onOpenChange,
  backGesture,
}: Pick<ModalSheetProps, "isOpen" | "onOpenChange"> & {
  isDismissable: boolean;
  backGesture: ModalSheetBackGesture;
}) {
  const navigation = use(ModalSheetNavigationContext);
  const current = useRef({ isDismissable, onOpenChange, backGesture });

  useEffect(() => {
    current.current = { isDismissable, onOpenChange, backGesture };
  }, [isDismissable, onOpenChange, backGesture]);

  useEffect(() => {
    if (!isOpen || !navigation) return;

    return navigation.register(
      () => {
        if (!current.current.isDismissable || !current.current.onOpenChange) return false;
        current.current.onOpenChange(false);

        return true;
      },
      {
        begin: () => current.current.backGesture.begin?.(),
        update: (progress) => current.current.backGesture.update(progress),
        cancel: (velocity) => current.current.backGesture.cancel(velocity),
      },
    );
  }, [isOpen, navigation]);

  return null;
}

function AccessibleSheetContainer({
  animateResize,
  ariaLabel,
  children,
  className,
  close,
  containerRef,
  expandOnScroll,
  frameRef,
  isDismissable,
  isOpen,
}: {
  animateResize: boolean;
  ariaLabel?: string;
  children: ReactNode;
  className?: ClassName;
  close: () => void;
  containerRef: RefObject<HTMLDivElement | null>;
  expandOnScroll: boolean;
  frameRef: RefObject<HTMLDivElement | null>;
  isDismissable: boolean;
  isOpen: boolean;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const [hasDescription, setHasDescription] = useState(false);
  const [hasTitle, setHasTitle] = useState(false);

  const contextValue: ModalSheetContextValue = {
    expandOnScroll,
    descriptionId,
    setHasDescription,
    setHasTitle,
    titleId,
  };

  const { overlayProps } = useOverlay(
    {
      isDismissable,
      isKeyboardDismissDisabled: !isDismissable,
      isOpen,
      onClose: close,
    },
    containerRef,
  );

  const { modalProps } = useModal();
  const { dialogProps } = useDialog({ "aria-label": ariaLabel }, containerRef);

  return (
    <ModalSheetContext value={contextValue}>
      <Sheet.Container
        ref={frameRef}
        className={cn(
          "right-0 mx-auto mt-12 w-full max-w-xl sm:mt-0",
          expandOnScroll && "pointer-events-none! h-full! max-h-full!",
          className,
        )}
      >
        <SheetSurface animateResize={animateResize} expandOnScroll={expandOnScroll}>
          <div
            {...mergeProps(overlayProps, modalProps, dialogProps)}
            ref={containerRef}
            aria-describedby={hasDescription ? descriptionId : undefined}
            aria-labelledby={hasTitle ? titleId : undefined}
            className="flex min-h-0 flex-1 flex-col outline-hidden"
          >
            {isDismissable ? <DismissButton onDismiss={close} /> : null}
            {children}
            {isDismissable ? <DismissButton onDismiss={close} /> : null}
          </div>
        </SheetSurface>
      </Sheet.Container>
    </ModalSheetContext>
  );
}

export function ModalSheetHeader({
  className,
  children,
  hideDragIndicator = false,
}: {
  className?: ClassName;
  children?: ReactNode;
  hideDragIndicator?: boolean;
}) {
  const { expandOnScroll } = useModalSheetContext();

  return (
    <Sheet.Header
      className={cn(
        "shrink-0 pb-2 pt-3 px-safe",
        expandOnScroll &&
          "surface sticky top-(--safe-area-inset-top) z-10 before:absolute before:inset-x-0 before:bottom-full before:h-(--safe-area-inset-top) before:bg-inherit",
        className,
      )}
    >
      <div data-modal-sheet-drag-handle="" className="flex flex-col gap-3">
        {hideDragIndicator ? null : (
          <div className="flex justify-center">
            <span
              aria-hidden="true"
              className="h-1.5 w-10 rounded-full bg-neutral-950/15 dark:bg-white/20"
            />
          </div>
        )}

        {children}
      </div>
    </Sheet.Header>
  );
}

export function ModalSheetTitle({ className, ...props }: HeadingProps) {
  const { titleId, setHasTitle } = useModalSheetContext();

  useEffect(() => {
    setHasTitle(true);

    return () => {
      setHasTitle(false);
    };
  }, [setHasTitle]);

  return (
    <Heading
      id={titleId}
      slot="title"
      className={cn(
        "text-base font-semibold tracking-tight text-neutral-950 dark:text-neutral-50",
        className,
      )}
      {...props}
    />
  );
}

export function ModalSheetDescription({ className, ...props }: ComponentPropsWithoutRef<"p">) {
  const { descriptionId, setHasDescription } = useModalSheetContext();

  useEffect(() => {
    setHasDescription(true);

    return () => {
      setHasDescription(false);
    };
  }, [setHasDescription]);

  return (
    <p
      id={descriptionId}
      className={cn("text-sm text-neutral-600 dark:text-neutral-400", className)}
      {...props}
    />
  );
}

export function ModalSheetContent({
  className,
  disableScroll,
  disableDrag,
  footer,
  ...props
}: ComponentPropsWithoutRef<"div"> & {
  /**
   * Turns off the sheet's own scroll area when a child (such as a `ListBox`) scrolls itself.
   */
  disableScroll?: boolean;
  /** Keep gestures in the body with its controls, leaving the header draggable. */
  disableDrag?: boolean;
  /** Keep actions below the scroll area and above the software keyboard. */
  footer?: ReactNode;
}) {
  const { expandOnScroll } = useModalSheetContext();

  const body = (
    <div
      className={cn(
        "min-h-0 px-safe",
        disableScroll ? "flex flex-auto flex-col overflow-hidden" : "pb-safe-offset-4",
        className,
      )}
      {...props}
    />
  );

  if (expandOnScroll)
    return (
      <>
        {body}
        {footer}
      </>
    );

  return (
    <>
      <Sheet.Content
        className="min-h-0"
        // Unstyled sheets share a mutable base style. A previous non-scrolling
        // sheet (e.g. the calculator) may have left its overflow set to clip.
        scrollStyle={{
          overflowY: disableScroll ? "clip" : "auto",
          // The library normally puts the keyboard inset inside the scroll area.
          // With a fixed footer, reserve it below the actions instead.
          ...(footer != null && { paddingBottom: 0 }),
        }}
        disableScroll={disableScroll}
        disableDrag={disableDrag || disableScroll}
        scrollClassName={disableScroll ? "flex min-h-0 flex-col" : "min-h-0"}
      >
        {body}
      </Sheet.Content>
      {footer != null && (
        <div className="shrink-0" style={{ paddingBottom: "var(--keyboard-inset-height, 0px)" }}>
          {footer}
        </div>
      )}
    </>
  );
}

export type ModalSheetActionTone = "default" | "danger";

function sheetRowFeedback(
  state: Pick<ButtonRenderProps, "isHovered" | "isFocusVisible" | "isPressed">,
  tone: ModalSheetActionTone,
) {
  return cn(
    rowClassName({ ...state, isPressing: state.isPressed }, tone),
    tone === "default" && "text-neutral-950 dark:text-neutral-50",
  );
}

export function ModalSheetSection({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return <div className={cn("px-safe-or-4 sm:px-safe-or-5", className)} {...props} />;
}

export function ModalSheetActions({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return <div className={cn("flex flex-col gap-1", className)} {...props} />;
}

export function ModalSheetChoices({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return (
    <div className={cn("px-safe-or-4 sm:px-safe-or-5 flex flex-col gap-1", className)} {...props} />
  );
}

export function ModalSheetAction({
  children,
  className,
  icon,
  tone = "default",
  ...props
}: Omit<AriaButtonProps, "children"> & {
  children: ReactNode;
  icon: IconProps["icon"];
  tone?: ModalSheetActionTone;
}) {
  return (
    <AriaButton
      className={(state) =>
        cn(
          state.defaultClassName,
          "grid min-h-14 w-full grid-cols-[1.25rem_minmax(0,1fr)] items-center gap-x-4 rounded-2xl py-4 text-left px-safe-or-4 sm:px-safe-or-5",
          sheetRowFeedback(state, tone),
          className,
        )
      }
      {...props}
    >
      <Icon
        icon={icon}
        width={20}
        height={20}
        className={cn(
          "col-start-1 row-start-1 shrink-0",
          tone === "danger"
            ? "text-rose-600 dark:text-rose-300"
            : "text-neutral-600 dark:text-neutral-400",
        )}
      />
      <span className="col-start-2 row-start-1 min-w-0 text-base leading-tight font-medium">
        {children}
      </span>
    </AriaButton>
  );
}

export function ModalSheetChoice({
  children,
  className,
  icon,
  label,
  ...props
}: Omit<ComponentProps<typeof Checkbox>, "children"> & {
  children: ReactNode;
  icon: IconProps["icon"];
  label: ReactNode;
}) {
  return (
    <Checkbox
      {...props}
      className={composeRenderProps(className, (className, state) =>
        cn(
          "min-h-16 w-full flex-row-reverse gap-4 rounded-2xl bg-neutral-100 px-4 py-2.5 text-left dark:bg-neutral-800",
          sheetRowFeedback(state, "default"),
          (state.isHovered || state.isFocusVisible) && "bg-neutral-200 dark:bg-neutral-700",
          state.isPressed && "bg-neutral-200 dark:bg-neutral-700",
          className,
        ),
      )}
    >
      <span className="grid min-w-0 flex-1 grid-cols-[1.25rem_minmax(0,1fr)] items-center gap-x-4 gap-y-0.5">
        <Icon
          icon={icon}
          width={20}
          height={20}
          className="col-start-1 row-span-2 row-start-1 size-5 self-center text-neutral-600 dark:text-neutral-400"
        />
        <span className="text-sm font-normal text-neutral-600 dark:text-neutral-400">{label}</span>
        <span className="col-start-2 text-base font-semibold break-words text-neutral-950 dark:text-neutral-50">
          {children}
        </span>
      </span>
    </Checkbox>
  );
}

function useModalSheetContext() {
  const context = use(ModalSheetContext);

  if (!context) {
    throw new Error("ModalSheet components must be used within ModalSheet.");
  }

  return context;
}
