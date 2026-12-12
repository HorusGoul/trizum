---
"@trizum/pwa": minor
"@trizum/analytics": minor
---

Add backwards-compatible Party and Expense Timeline with deleted expense restore

- Adds a compact Timeline view in the Party overflow menu (`/party/$partyId/timeline`) with day-grouped filters (`All`, `Edits`, `Deleted`, `People`), field-level edit diffs, and deleted expense snapshot inspection with one-tap restore.
- Adds a per-expense Timeline trigger row and history sheet inside Expense Detail with inline expandable diffs and full `created → edited → deleted → restored` continuity.
- Stores timeline history in optional, append-only Automerge `PartyTimelineChunk` documents (`timelineChunkRefs`) while keeping physical `deleteAt()` deletions and existing `calculateExpenseHash` inputs intact for full backwards compatibility with older clients.
- Tracks simultaneous `__editCopy` collaborators (`Sofia & Mateo edited…`), coalesces sequential same-actor edits within 5 minutes at read time, and deduplicates concurrent offline restores safely.
