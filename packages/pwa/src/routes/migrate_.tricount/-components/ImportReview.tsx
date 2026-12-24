import { Trans, useLingui } from "@lingui/react/macro";
import { ModalSheetContent, ModalSheetSection } from "@trizum/ui/ModalSheet";
import { Button } from "@trizum/ui/Button";
import { Checkbox } from "@trizum/ui/Checkbox";
import type { MigrationData } from "#src/models/migration.ts";
import { PartySummary } from "./PartySummary.js";

export function ImportReview({
  data,
  attachments,
  error,
  onAttachmentsChange,
  onImport,
}: {
  data: MigrationData;
  attachments: boolean;
  error?: string;
  onAttachmentsChange: (selected: boolean) => void;
  onImport: () => void;
}) {
  const { t } = useLingui();

  return (
    <>
      <ModalSheetContent className="pb-0!">
        <ModalSheetSection className="flex flex-col gap-4 py-2">
          {error && (
            <p
              role="alert"
              className="text-danger-600 dark:text-danger-400 text-sm leading-relaxed"
            >
              {error}
            </p>
          )}
          <PartySummary data={data} />
          {data.photos.length > 0 && (
            <Checkbox
              className="min-h-14 flex-row-reverse justify-between gap-3 rounded-3xl bg-neutral-100 px-4 py-3 text-base font-normal dark:bg-neutral-800"
              isSelected={attachments}
              onChange={onAttachmentsChange}
            >
              <span>
                <Trans>Import attachments</Trans>{" "}
                <span className="text-neutral-500">({data.photos.length})</span>
              </span>
            </Checkbox>
          )}
          <p className="px-1 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
            <Trans>This creates a separate copy in trizum. Changes won’t sync with Tricount.</Trans>
          </p>
        </ModalSheetSection>
      </ModalSheetContent>
      <ModalSheetSection className="pb-safe-offset-4 shrink-0 pt-3">
        <Button size="lg" color="accent" className="font-semibold" onPress={onImport}>
          {error ? t`Try again` : t`Import party`}
        </Button>
      </ModalSheetSection>
    </>
  );
}
