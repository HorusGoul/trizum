import { t } from "@lingui/core/macro";
import { useBackNavigation } from "#src/hooks/useBackNavigation.js";
import { IconButton } from "@trizum/ui/IconButton";

export function BackButton() {
  const goBack = useBackNavigation();

  return (
    <IconButton
      icon="lucide.arrow-left"
      sound="back"
      aria-label={t`Go Back`}
      className="shrink-0"
      onPress={goBack}
    />
  );
}
