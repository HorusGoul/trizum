import { createContext } from "react";
import type { SharedReceipt } from "#src/lib/sharedReceipt.ts";

export const SharedReceiptContext = createContext<{
  photo: SharedReceipt;
  claimScan: () => boolean;
  remove: () => void;
} | null>(null);
