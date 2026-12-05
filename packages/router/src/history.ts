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

// `__hashScrollIntoViewOptions` is declared by @trizum/router-core, which reads it.
declare module "@trizum/router-history" {
  interface HistoryState {
    __tempLocation?: HistoryLocation;
    __tempKey?: string;
  }
}

declare module "@tanstack/history" {
  interface HistoryState {
    __tempLocation?: HistoryLocation;
    __tempKey?: string;
    __hashScrollIntoViewOptions?: boolean | ScrollIntoViewOptions;
  }
}
