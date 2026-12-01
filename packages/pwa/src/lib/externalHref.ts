/** An absolute URL that leaves the app, as opposed to a typed router destination. */
export type ExternalHref = `${"http" | "https" | "mailto"}:${string}`;

export function isExternalHref(href: string): href is ExternalHref {
  return /^(https?|mailto):/i.test(href);
}
