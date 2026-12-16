---
"@trizum/pwa": minor
"@trizum/ui": minor
---

Long-press an expense to edit, duplicate, or delete it. Deleting asks for confirmation. You can also duplicate a single-payer expense from its detail menu and review the copy with today's date before saving. Keyboard focus now stays visible around each expense in the list.

Expenses with multiple payers keep their original contributions because the list and details menus hide Edit and Duplicate for them.

On desktop, the expense menu button floats over the card on hover. The new `overlay` option for `ItemActions` keeps the full card width available for content.
