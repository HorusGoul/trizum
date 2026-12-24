import "./lib/startupLogging.ts";
import { initializeStorage } from "./lib/storage.ts";

// Auth restores the remembered account at module evaluation. Hydrate its token
// and the active profile before loading any module that can observe either.
const ready = await initializeStorage(async () => {
  const { showStorageRecovery } = await import("./components/StorageRecovery.tsx");
  showStorageRecovery();
});

if (ready) await import("./main.tsx");
