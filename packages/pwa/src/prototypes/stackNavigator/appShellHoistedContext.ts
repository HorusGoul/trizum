// PROTOTYPE — throwaway. See ./README.md.

import { createContext } from "react";

/** True when the app-level pieces are already mounted above the router. */
export const AppShellHoistedContext = createContext(false);
