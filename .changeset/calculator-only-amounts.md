---
"@trizum/pwa": minor
"@trizum/mobile": minor
"@trizum/ui": patch
"@trizum/analytics": patch
---

Edit every amount with the calculator

- Tapping or focusing an amount field always opens the calculator. The native keyboard and text selection no longer appear, and the calculator button inside each field is gone.
- The calculator now also edits the exchange rate, keeping every decimal, and the amounts on the expense template screen.
- The "Auto-open calculator" setting is removed from Settings and from the expense editor menu. Analytics drops `calculator_auto_open_enabled` and `calculator_auto_open_disabled`.
- The calculator sheet can be dragged while its amount field has focus.
- While its calculator is open, an amount keeps what you are entering when another device edits the same expense.
