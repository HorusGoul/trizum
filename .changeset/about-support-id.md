---
"@trizum/pwa": minor
---

Show a Support ID on the About page

- A new "Support ID" row under Support shows the ID that feature rollouts use for this account or device: `user:<id>` when signed in, `anon:<key>` when signed out. Tapping it copies the full ID, prefix included.
- The row is hidden while the session is loading, under Do Not Track or Global Privacy Control, and on signed-out devices that don't have a rollout key yet.
