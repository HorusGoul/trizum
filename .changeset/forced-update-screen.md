---
"@trizum/pwa": minor
"@trizum/mobile": minor
"@trizum/analytics": minor
---

Add a version-based forced update

- The app reads the `forceUpdateUpToVersion` cutoff and the Worker build version from `POST /api/flags`. Clients at or below that version must update when a newer version is available to them. An empty value turns forced updates off.
- Only the launch check can show the screen, so it never interrupts a form in progress. Later checks can only clear it.
- Android installs from outside Google Play are asked to download the newest version from wherever they got the app, with a link to GitHub. This applies only once that release has an APK attached. Play installs that cannot run the in-app flow, or have no Play services, open the Play listing. These updates also appear in the existing "Update available" button.
- iPhones whose iOS is too old for the newest version are asked to update iOS first, and are no longer offered an App Store update they can't install.
- Analytics adds `forced_update_shown` and `forced_update_requested`, which send only the app version and platform.
