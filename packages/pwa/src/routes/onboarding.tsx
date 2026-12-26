import { createFileRoute } from "@trizum/router";
import { Onboarding } from "#src/components/onboarding/Onboarding.tsx";
import { useBackNavigation } from "#src/hooks/useBackNavigation.ts";
import { parentAt } from "#src/lib/routeParents.ts";

export const Route = createFileRoute("/onboarding")({
  parent: parentAt("/settings"),
  component: Replay,
});

function Replay() {
  const back = useBackNavigation();

  return <Onboarding onSkip={back} replay />;
}
