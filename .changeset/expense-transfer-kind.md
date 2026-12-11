---
"@trizum/pwa": minor
"@trizum/mcp": minor
---

Distinguish debt settlements from cross-group debt transfers with `transferKind`

- Persists an optional `transferKind` discriminator (`"settlement"`, `"cross-group-out"`, or `"cross-group-in"`) on new transfer expenses across direct settlements, cross-group debt transfers, and Tricount `BALANCE` imports while keeping `isTransfer: true` intact.
- Preserves `isTransfer` and `transferKind` when editing transfer expenses so edited transfers stay excluded from party spending statistics.
- Exposes optional `transferKind` on the MCP `get_expense` response when recorded on an expense.
