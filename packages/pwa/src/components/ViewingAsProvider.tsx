import type { ReactNode } from "react";
import { ViewingContext, useViewingState } from "#src/hooks/useViewingParticipant.ts";

export function ViewingAsProvider({ children }: { children: ReactNode }) {
  const value = useViewingState();

  return <ViewingContext value={value}>{children}</ViewingContext>;
}
