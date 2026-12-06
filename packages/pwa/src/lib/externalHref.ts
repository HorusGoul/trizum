/** An absolute URL that leaves the app, as opposed to a typed router destination. */
export type ExternalHref = `${"http" | "https" | "mailto"}:${string}`;

export function isExternalHref(href: string): href is ExternalHref {
  return /^(https?|mailto):/i.test(href);
}

/**
 * Opens an external URL outside the app. Native shells hand it to the system,
 * which routes store listings to their store app.
 */
export function openExternalHref(href: ExternalHref): void {
  window.open(href, "_blank", "noopener,noreferrer");
}
