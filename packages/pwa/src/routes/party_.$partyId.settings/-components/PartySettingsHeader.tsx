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
    <div className="mt-safe container flex h-16 items-center px-2">
      <BackButton />

      <h1 className="max-h-12 truncate px-4 text-xl font-medium">{title}</h1>

      <div className="flex-1" />
      {submitButton}
    </div>
  );
}
