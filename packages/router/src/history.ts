import type { HistoryLocation } from "@trizum/router-history";

export {
  createHistory,
  createBrowserHistory,
  createHashHistory,
  createMemoryHistory,
} from "@trizum/router-history";

export type {
  BlockerFn,
  HistoryLocation,
  RouterHistory,
  ParsedPath,
  HistoryState,
} from "@trizum/router-history";

declare module "@trizum/router-history" {
  interface HistoryState {
    __tempLocation?: HistoryLocation;
    __tempKey?: string;
    __hashScrollIntoViewOptions?: boolean | ScrollIntoViewOptions;
  }
}

declare module "@tanstack/history" {
  interface HistoryState {
    __tempLocation?: HistoryLocation;
    __tempKey?: string;
    __hashScrollIntoViewOptions?: boolean | ScrollIntoViewOptions;
  }
}
