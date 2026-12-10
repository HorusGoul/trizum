---
"@trizum/pwa": minor
---

Show a Support ID on the About page

- A new "Support ID" row under Support shows the ID that feature rollouts use for this account or device: `user:<id>` when signed in, `anon:<key>` when signed out. Tapping it copies the full ID, prefix included.
- Signed-out users only see the row when their session has loaded, their device has a rollout key, and neither Do Not Track nor Global Privacy Control is enabled.
