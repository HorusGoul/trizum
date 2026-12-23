import { t } from "@lingui/core/macro";
import { useForm } from "@tanstack/react-form";
import { Suspense, useId } from "react";
import { ScreenHeader } from "#src/components/ScreenHeader.tsx";
import { extractTricountId } from "#src/lib/tricount.ts";
import { Checkbox } from "@trizum/ui/Checkbox";
import { IconButton } from "@trizum/ui/IconButton";
import { AppTextField } from "@trizum/ui/fields/TextField";
import type { MigrateParams } from "./types.js";
import { validateTricountKey } from "./validation.js";

export function IdleState({
  onSubmit,
  defaultValues = { key: "", importAttachments: true },
}: {
  onSubmit: (values: MigrateParams) => void;
  defaultValues?: MigrateParams;
}) {
  const form = useForm({
    defaultValues,
    onSubmit: ({ value }) => {
      const key = extractTricountId(value.key);

      if (!key) {
        throw new Error(t`Invalid tricount URL or key`);
      }

      onSubmit(value);
    },
  });

  const formId = useId();

  return (
    <div className="pb-safe flex min-h-full flex-col">
      <ScreenHeader title={t`Migrate from Tricount`}>
        <form.Subscribe selector={(state) => [state.canSubmit, state.isSubmitting]}>
          {([canSubmit, isSubmitting]) =>
            canSubmit ? (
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

      <div className="h-2" />

      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          void form.handleSubmit();
        }}
        className="container mt-4 flex flex-col gap-6 px-4"
      >
        <form.Field name="key" validators={{ onChange: ({ value }) => validateTricountKey(value) }}>
          {(field) => (
            <AppTextField
              label={t`Tricount URL or key`}
              description={t`Paste the Tricount sharing message, URL (e.g., https://tricount.com/abc123), or the direct key`}
              name={field.name}
              value={field.state.value}
              onChange={field.handleChange}
              onBlur={field.handleBlur}
              errorMessage={field.state.meta.errors?.join(", ")}
              isInvalid={field.state.meta.isTouched && field.state.meta.errors?.length > 0}
            />
          )}
        </form.Field>

        <form.Field name="importAttachments">
          {(field) => (
            <Checkbox
              name={field.name}
              isSelected={field.state.value}
              onChange={(isSelected) => {
                field.handleChange(isSelected);
              }}
            >
              {t`Import attachments`}
            </Checkbox>
          )}
        </form.Field>
      </form>
    </div>
  );
}
