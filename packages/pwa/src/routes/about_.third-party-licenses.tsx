import { parentAt } from "#src/lib/routeParents.ts";
import { Trans } from "@lingui/react/macro";
import { t } from "@lingui/core/macro";
import { ScreenHeader } from "#src/components/ScreenHeader.tsx";
import { createFileRoute } from "@trizum/router";

async function fetchLicenses(): Promise<string> {
  const response = await fetch("/THIRD-PARTY-LICENSES.txt");

  if (!response.ok) {
    throw new Error(t`Failed to load licenses`);
  }

  return response.text();
}

export const Route = createFileRoute("/about_/third-party-licenses")({
  parent: parentAt("/about"),
  component: ThirdPartyLicenses,
  loader: async () => {
    const content = await fetchLicenses();

    return { content };
  },
  pendingComponent: () => (
    <div className="flex min-h-full flex-col">
      <ScreenHeader title={t`Third-Party Licenses`} />

      <div className="container flex flex-1 flex-col items-center justify-center gap-4 px-4 py-6">
        <output className="text-neutral-600 dark:text-neutral-400">
          <Trans>Loading licenses...</Trans>
        </output>
      </div>
    </div>
  ),
  errorComponent: ({ error }) => (
    <div className="flex min-h-full flex-col">
      <ScreenHeader title={t`Third-Party Licenses`} />

      <div role="alert" className="px-safe-or-3.5 container pt-1">
        <div className="surface flex flex-col gap-2 rounded-3xl p-5 [overflow-wrap:anywhere]">
          <p className="text-danger-700 dark:text-danger-300 text-center">
            <Trans>Failed to load licenses. Please try again later.</Trans>
          </p>
          {error instanceof Error && (
            <p className="text-center text-sm text-neutral-600 dark:text-neutral-400">
              {error.message}
            </p>
          )}
        </div>
      </div>
    </div>
  ),
});

function ThirdPartyLicenses() {
  const { content } = Route.useLoaderData();

  return (
    <div className="flex min-h-full flex-col">
      <ScreenHeader title={t`Third-Party Licenses`} />

      <div className="px-safe-or-3.5 pb-safe-offset-8 container flex flex-col gap-4 pt-1">
        <p className="px-1 text-pretty text-neutral-600 dark:text-neutral-400">
          <Trans>
            This application uses the following open source libraries and tools. Below are their
            licenses and attributions.
          </Trans>
        </p>

        <pre className="surface rounded-3xl p-4 text-sm leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap text-neutral-950 dark:text-neutral-50">
          {content}
        </pre>
      </div>
    </div>
  );
}
