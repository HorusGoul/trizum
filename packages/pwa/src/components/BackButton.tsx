import { t } from "@lingui/core/macro";
import { useBackNavigation } from "#src/hooks/useBackNavigation.js";
import { IconButton } from "@trizum/ui/IconButton";

export function BackButton({ floating = false }: { floating?: boolean }) {
  const goBack = useBackNavigation();

  return (
    <IconButton
      icon={floating ? "lucide.chevron-left" : "lucide.arrow-left"}
      aria-label={t`Go Back`}
      className={floating ? "size-12 shrink-0" : "shrink-0"}
      onPress={goBack}
    />
  );
}
