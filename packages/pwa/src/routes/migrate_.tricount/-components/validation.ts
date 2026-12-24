import { t } from "@lingui/core/macro";
import { extractTricountId } from "#src/lib/tricount.ts";

export function validateTricountKey(value: string) {
  if (!value) {
    return t`Tricount key or URL is required`;
  }

  const extractedId = extractTricountId(value);

  if (!extractedId) {
    return t`Paste a valid Tricount sharing message, link or key.`;
  }

  return undefined;
}
