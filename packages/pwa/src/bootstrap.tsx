import { initializeStorage } from "./lib/storage.ts";

// Auth restores the remembered account at module evaluation. Hydrate its token
// and the active profile before loading any module that can observe either.
try {
  await initializeStorage();
} catch (error) {
  // Opening a fresh profile here would hide the user's existing documents.
  const { showStorageRecovery } = await import("./components/StorageRecovery.tsx");
  showStorageRecovery();
  throw error;
}

await import("./main.tsx");
