import type { RouteParent, RouteParentContext } from "@trizum/router";
import type { FileRoutesByTo } from "#src/routeTree.gen.ts";

// Where Back leads from a screen when no history is behind it: after a deep link, a reload,
// or a launch straight into it. Each route declares one as its `parent`.

/** A parent checked against the routes that exist. */
export function parentAt(
  to: keyof FileRoutesByTo,
  params?: Record<string, string>,
  search?: { tab: "expenses" | "balances" },
): RouteParent {
  return { to, params, search };
}

export const partyParent = ({ params }: RouteParentContext) => parentAt("/party/$partyId", params);

/** For the screens reached from the balances tab. */
export const partyBalancesParent = ({ params }: RouteParentContext) =>
  parentAt("/party/$partyId", params, { tab: "balances" });

export const partySettingsParent = ({ params }: RouteParentContext) =>
  parentAt("/party/$partyId/settings", params);
