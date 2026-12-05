import { t } from "@lingui/core/macro";
import { useMediaFile } from "#src/hooks/useMediaFile.ts";
import { RowButton } from "@trizum/ui/RowButton";

export function PhotoItemById({ photoId, onPress }: { photoId: string; onPress: () => void }) {
  const { url } = useMediaFile(photoId);

  return (
    <RowButton
      aria-label={t`View photo`}
      className="w-auto rounded-2xl"
      onContextMenu={(e) => e.preventDefault()}
      onPress={onPress}
    >
      <img src={url} className="block h-32 w-32 rounded-2xl object-cover" alt="" />
    </RowButton>
  );
}
