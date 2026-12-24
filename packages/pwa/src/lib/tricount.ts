const tricountUrlPattern = /https?:\/\/(?:www\.)?tricount\.com\/[^\s<>"']+/i;
const tricountKeyPattern = /^[a-zA-Z0-9]+$/;
const localeSegmentPattern = /^[a-z]{2}(?:-[a-z]{2})?$/i;

// Keep the deadline active through response body reads, even after headers arrive.
export async function withTricountTimeout<T>(request: (signal: AbortSignal) => Promise<T>) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60_000);

  try {
    return await request(controller.signal);
  } finally {
    clearTimeout(timeout);
  }
}

export function extractTricountId(input: string): string | null {
  const value = input.trim();
  const urlMatch = value.match(tricountUrlPattern);

  if (urlMatch) {
    return extractTricountIdFromUrl(urlMatch[0]);
  }

  if (tricountKeyPattern.test(value)) {
    return value;
  }

  return null;
}

function extractTricountIdFromUrl(value: string): string | null {
  try {
    const url = new URL(value.replace(/[),.;:!?]+$/, ""));
    const pathSegments = url.pathname.split("/").filter(Boolean);

    const idSegments =
      pathSegments.length > 1 && localeSegmentPattern.test(pathSegments[0] ?? "")
        ? pathSegments.slice(1)
        : pathSegments;

    return idSegments.find((segment) => tricountKeyPattern.test(segment)) ?? null;
  } catch {
    return null;
  }
}
