import { t } from "@lingui/core/macro";
import { Suspense } from "react";
import type { Expense } from "#src/models/expense.js";
import { Icon } from "@trizum/ui/Icon";
import { Skeleton } from "@trizum/ui/Skeleton";
import { PhotoItemById } from "./PhotoItemById.js";

interface PhotosProps extends Partial<Pick<Expense, "photos">> {
  onOpenGallery: (index: number) => void;
}

const EMPTY_PHOTOS: Expense["photos"] = [];

export function Photos({ photos = EMPTY_PHOTOS, onOpenGallery }: PhotosProps) {
  const hasMultiple = photos.length > 1;

  if (photos.length === 0) {
    return null;
  }

  return (
    <dl className="flex flex-col gap-2">
      <dt className="flex items-center gap-2 px-1 text-sm text-neutral-600 dark:text-neutral-400">
        <Icon icon={hasMultiple ? "lucide.images" : "lucide.image"} aria-hidden="true" />

        <span className="font-medium">{t`Attachments`}</span>
      </dt>

      <dd className="no-scrollbar -my-2 flex gap-3 overflow-x-auto px-1 py-2">
        {photos.map((photoId, index) => (
          <Suspense key={photoId} fallback={<Skeleton className="h-32 w-32 rounded-2xl" />}>
            <PhotoItemById photoId={photoId} onPress={() => onOpenGallery(index)} />
          </Suspense>
        ))}
      </dd>
    </dl>
  );
}
