# Architecture

trizum is built as a **monorepo**. Its architecture is shaped around groups editing expenses together, often on a trip with patchy signal: every change lands on the device first, so the app stays fast, and then syncs to everyone else in the group and across your own devices.

## Data flow

1. **Local Changes**. All user actions immediately update the local Automerge document
2. **Persistence**. Documents are stored in IndexedDB for offline access
3. **Sync**. When online, changes are synchronized via WebSocket to the server
4. **Conflict Resolution**. Automerge CRDTs automatically merge changes from multiple devices

[Project overview](../README.md). For implementation, start with the [PWA](../packages/pwa/README.md) or [sync server](../packages/server/README.md).
