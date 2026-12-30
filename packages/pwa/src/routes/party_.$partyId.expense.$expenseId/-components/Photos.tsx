import { t } from "@lingui/core/macro";
import { Suspense } from "react";
import type { Expense } from "#src/models/expense.js";
import { Skeleton } from "@trizum/ui/Skeleton";
import { PhotoItemById } from "./PhotoItemById.js";
import { ExpenseSection } from "./ExpenseSection.tsx";

interface PhotosProps extends Partial<Pick<Expense, "photos">> {
  onOpenGallery: (index: number) => void;
}

const EMPTY_PHOTOS: Expense["photos"] = [];

export function Photos({ photos = EMPTY_PHOTOS, onOpenGallery }: PhotosProps) {
  if (photos.length === 0) {
    return null;
  }

  return (
    <ExpenseSection title={t`Attachments`}>
      <dd className="no-scrollbar -my-2 flex gap-3 overflow-x-auto px-1 py-2">
        {photos.map((photoId, index) => (
          <Suspense key={photoId} fallback={<Skeleton className="h-32 w-32 rounded-2xl" />}>
            <PhotoItemById photoId={photoId} onPress={() => onOpenGallery(index)} />
          </Suspense>
        ))}
      </dd>
    </ExpenseSection>
  );
}
