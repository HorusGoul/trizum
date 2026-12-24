import { useId, type ReactNode } from "react";
import { ModalSheetContent, ModalSheetSection } from "@trizum/ui/ModalSheet";
import { AppTextField } from "@trizum/ui/fields/TextField";
import { Button } from "@trizum/ui/Button";

export function PartyEntry({
  name,
  label,
  placeholder,
  description,
  value,
  onChange,
  error,
  action,
  onSubmit,
  children,
  busy = false,
}: {
  name: string;
  label: string;
  placeholder: string;
  description: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  action: string;
  onSubmit: () => void;
  children: ReactNode;
  busy?: boolean;
}) {
  const formId = useId();
  const enabled = !!value.trim() && !error && !busy;

  return (
    <>
      <ModalSheetContent className="pb-0!">
        <ModalSheetSection>
          <form
            id={formId}
            className="flex flex-col gap-4 py-2 [@media(max-height:500px)]:gap-2 [@media(max-height:500px)]:py-0"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            onSubmit={(event) => {
              event.preventDefault();

              if (enabled) onSubmit();
            }}
          >
            <AppTextField
              name={name}
              label={label}
              placeholder={placeholder}
              description={error ? undefined : description}
              className="gap-2 [&_input]:h-14 [&_input]:rounded-2xl [&_input]:bg-neutral-100 [&_input]:px-4 [&_input]:text-base dark:[&_input]:bg-neutral-800 [&_label]:font-medium [@media(max-height:500px)]:gap-1 [@media(max-height:500px)]:[&_input]:h-12"
              value={value}
              onChange={onChange}
              isReadOnly={busy}
              isInvalid={!!error}
              errorMessage={error}
            />
            {children}
          </form>
        </ModalSheetSection>
      </ModalSheetContent>
      <ModalSheetSection className="pb-safe-offset-4 shrink-0 pt-3">
        <Button
          size="lg"
          type="submit"
          form={formId}
          className="font-semibold"
          color="accent"
          isDisabled={!enabled}
        >
          {action}
        </Button>
      </ModalSheetSection>
    </>
  );
}
