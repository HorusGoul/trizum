import { useLingui } from "@lingui/react/macro";
import { use, useEffect, useState, type ReactNode } from "react";
import { IconButton } from "@trizum/ui/IconButton";
import {
  ModalSheet,
  ModalSheetHeader,
  ModalSheetSection,
  ModalSheetTitle,
} from "@trizum/ui/ModalSheet";
import { ModalSheetNavigationContext } from "@trizum/ui/modalSheetNavigation";
import { useBackNavigation } from "#src/hooks/useBackNavigation.ts";

export function PartyEntrySheet({
  title,
  busy = false,
  onBack,
  children,
}: {
  title: string;
  busy?: boolean;
  onBack?: () => void;
  children: ReactNode;
}) {
  const { t } = useLingui();
  const goBack = useBackNavigation();
  const [open, setOpen] = useState(true);
  const navigation = use(ModalSheetNavigationContext);

  // The review is a step inside this sheet. Back edits the link, while
  // dragging the sheet away or tapping Close dismisses the entire route.
  useEffect(() => {
    if (!open || !onBack) return;

    return navigation?.register(() => {
      onBack();

      return true;
    });
  }, [open, onBack, navigation]);

  return (
    <ModalSheet
      aria-label={title}
      isOpen={open}
      isDismissable={!busy}
      onOpenChange={setOpen}
      onCloseEnd={goBack}
    >
      <ModalSheetHeader>
        <ModalSheetSection className="flex items-center gap-2">
          {onBack && (
            <IconButton
              icon="lucide.chevron-left"
              aria-label={t`Go Back`}
              onPress={onBack}
              className="size-11 shrink-0"
            />
          )}
          <ModalSheetTitle
            className="flex-1 text-2xl font-bold tracking-tight max-[360px]:text-lg"
            aria-live="polite"
          >
            {title}
          </ModalSheetTitle>
          <IconButton
            icon="lucide.x"
            aria-label={t`Close`}
            onPress={() => setOpen(false)}
            isDisabled={busy}
            className="size-11 shrink-0"
          />
        </ModalSheetSection>
      </ModalSheetHeader>
      {children}
    </ModalSheet>
  );
}
