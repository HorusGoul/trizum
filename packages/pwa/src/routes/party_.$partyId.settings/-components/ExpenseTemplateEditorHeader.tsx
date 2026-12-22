import { t } from "@lingui/core/macro";
import { Suspense } from "react";
import type { AppFormApi } from "#src/lib/reactFormTypes.ts";
import type { ExpenseTemplateEditorValues } from "#src/models/expenseTemplate.ts";
import { IconButton } from "@trizum/ui/IconButton";
import { ScreenHeader } from "#src/components/ScreenHeader.tsx";

export function ExpenseTemplateEditorHeader({
  form,
  formId,
  isNew,
  scrollOnMobile,
}: {
  form: AppFormApi<ExpenseTemplateEditorValues>;
  formId: string;
  isNew: boolean;
  scrollOnMobile: boolean;
}) {
  return (
    <ScreenHeader
      scrollOnMobile={scrollOnMobile}
      title={isNew ? t`New template` : t`Edit template`}
    >
      <form.Subscribe selector={(state) => [state.canSubmit, state.isSubmitting, state.isDirty]}>
        {([canSubmit, isSubmitting, isDirty]) =>
          canSubmit && (isNew || isDirty) ? (
            <Suspense fallback={null}>
              <IconButton
                icon="lucide.check"
                className="size-12 shrink-0"
                aria-label={isSubmitting ? t`Submitting...` : t`Save`}
                color="accent"
                type="submit"
                form={formId}
                isDisabled={isSubmitting}
              />
            </Suspense>
          ) : null
        }
      </form.Subscribe>
    </ScreenHeader>
  );
}
