import { optionalSearchTextSchema } from "#src/lib/routerSearch.ts";
import type { AppSearch } from "#src/lib/routerSearch.ts";
import { createFileRoute } from "@tanstack/react-router";
import {
  CloudSyncSettingsView,
  type CloudSyncSearchParams,
} from "#src/components/CloudSyncSettingsView.tsx";
import { parseAuthReturnTo } from "#src/lib/authReturnTo.ts";
import { isKnownSignedOut } from "#src/lib/auth-client.ts";

export const Route = createFileRoute("/_home/settings_/cloud-sync")({
  validateSearch: (search: AppSearch): CloudSyncSearchParams => ({
    auth: search.auth === "success" ? ("success" as const) : undefined,
    error: optionalSearchTextSchema.parse(search.error),
    returnTo: parseAuthReturnTo(search.returnTo),
  }),
  // PROTOTYPE: read by the stack navigator; ignored by the single router.
  // The route is the sign-in dialog while signed out and a full page otherwise.
  staticData: {
    presentation: () => (isKnownSignedOut() ? "modal" : "screen"),
    background: "/",
  },
  component: CloudSyncSettings,
});

function CloudSyncSettings() {
  return <CloudSyncSettingsView search={Route.useSearch()} />;
}
