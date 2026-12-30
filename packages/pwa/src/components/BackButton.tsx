import { useLingui } from "@lingui/react/macro";
import { useBackNavigation } from "#src/hooks/useBackNavigation.js";
import { IconButton } from "@trizum/ui/IconButton";

export function BackButton({ compact, onPress }: { compact?: boolean; onPress?: () => void }) {
  const { t } = useLingui();
  const goBack = useBackNavigation();

  return (
    <IconButton
      icon="lucide.chevron-left"
      iconClassName="-translate-x-px"
      aria-label={t`Go Back`}
      className={compact ? "size-11 shrink-0" : "size-12 shrink-0"}
      onPress={onPress ?? goBack}
    />
  );
}
