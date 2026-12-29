import { useLingui } from "@lingui/react/macro";
import { useBackNavigation } from "#src/hooks/useBackNavigation.js";
import { IconButton } from "@trizum/ui/IconButton";

export function BackButton({ onPress }: { onPress?: () => void }) {
  const { t } = useLingui();
  const goBack = useBackNavigation();

  return (
    <IconButton
      icon="lucide.chevron-left"
      aria-label={t`Go Back`}
      className="size-12 shrink-0"
      onPress={onPress ?? goBack}
    />
  );
}
