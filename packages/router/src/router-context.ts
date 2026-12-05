import { createContext } from "react";
import type { AnyRouter } from "@trizum/router-core";

export const routerContext = createContext<AnyRouter>(null as any);
