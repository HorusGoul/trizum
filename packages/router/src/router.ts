import { RouterCore, type CreateRouterFn } from "@trizum/router-core";
import type { RouterHistory } from "@trizum/router-history";
import type { AnyRoute, TrailingSlashOption } from "@trizum/router-core";
import type { ErrorRouteComponent, NotFoundRouteComponent, RouteComponent } from "./route";

declare module "@trizum/router-core" {
  export interface RouterOptionsExtensions {
    defaultComponent?: RouteComponent;
    defaultErrorComponent?: ErrorRouteComponent;
    defaultPendingComponent?: RouteComponent;
    defaultNotFoundComponent?: NotFoundRouteComponent;
    Wrap?: (props: { children: any }) => React.JSX.Element;
    InnerWrap?: (props: { children: any }) => React.JSX.Element;
    defaultOnCatch?: (error: Error, errorInfo: React.ErrorInfo) => void;
    defaultRemountDeps?: (opts: {
      routeId: string;
      loaderDeps: unknown;
      params: unknown;
      search: unknown;
      // oxlint-disable-next-line anti-slop/no-unknown-returns -- Remount deps are opaque; the router only compares them.
    }) => unknown;
  }
}

export const createRouter: CreateRouterFn = /*#__PURE__*/ (options) => {
  return new Router(options);
};

export class Router<
  in out TRouteTree extends AnyRoute,
  in out TTrailingSlashOption extends TrailingSlashOption = "never",
  in out TDefaultStructuralSharingOption extends boolean = false,
  in out TRouterHistory extends RouterHistory = RouterHistory,
  in out TDehydrated extends Record<string, any> = Record<string, any>,
> extends RouterCore<
  TRouteTree,
  TTrailingSlashOption,
  TDefaultStructuralSharingOption,
  TRouterHistory,
  TDehydrated
> {}
