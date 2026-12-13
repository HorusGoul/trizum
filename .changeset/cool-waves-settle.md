---
"@trizum/ui": patch
"@trizum/pwa": patch
---

Keep pull-to-refresh responsive in parties with long expense histories. Refresh now loads older expenses in the worker and returns the list as soon as the calculation and release animation finish. If an older expense chunk is unavailable offline, refresh keeps the previous balances and lets you retry without restarting the app. Reduce layout work when bottom sheets resize or stretch past the screen edge.
