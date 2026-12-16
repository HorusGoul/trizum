import type { ReactNode } from "react";
import { BackButton } from "#src/components/BackButton.js";

export function PartySettingsHeader({
  submitButton,
  title,
}: {
  submitButton?: ReactNode;
  title: ReactNode;
}) {
  return (
    <div className="pt-safe container flex h-[calc(4rem+var(--device-inset-top,0px))] shrink-0 items-center px-2">
      <BackButton />

      <h1 className="max-h-12 truncate px-4 text-xl font-medium">{title}</h1>

      <div className="flex-1" />
      {submitButton}
    </div>
  );
}
