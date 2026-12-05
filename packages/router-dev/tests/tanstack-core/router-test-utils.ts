import { RouterCore } from "@tanstack/router-core";
import type { RouterHistory } from "@tanstack/history";
import type {
  AnyRoute,
  AnyRouter,
  RouterConstructorOptions,
  TrailingSlashOption,
} from "@tanstack/router-core";

export function createTestRouter<
  TRouteTree extends AnyRoute,
  TTrailingSlashOption extends TrailingSlashOption = "never",
  TDefaultStructuralSharingOption extends boolean = false,
  TRouterHistory extends RouterHistory = RouterHistory,
  TDehydrated extends Record<string, any> = Record<string, any>,
>(
  options: RouterConstructorOptions<
    TRouteTree,
    TTrailingSlashOption,
    TDefaultStructuralSharingOption,
    TRouterHistory,
    TDehydrated
  >,
) {
  return new RouterCore(options);
}
