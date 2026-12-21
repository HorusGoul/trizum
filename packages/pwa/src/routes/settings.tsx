import { useLingui } from "@lingui/react/macro";
import { createFileRoute } from "@trizum/router";
import { ProfileContent } from "#src/components/profile/ProfileContent.tsx";
import { ProfileScreen } from "#src/components/profile/ProfileLayout.tsx";
import { parentAt } from "#src/lib/routeParents.ts";

export const Route = createFileRoute("/settings")({
  parent: parentAt("/"),
  component: Settings,
});

function Settings() {
  const { t } = useLingui();

  return (
    <ProfileScreen title={t`Profile`}>
      <ProfileContent />
    </ProfileScreen>
  );
}
