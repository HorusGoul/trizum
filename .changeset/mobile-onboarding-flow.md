---
"@trizum/pwa": minor
"@trizum/ui": minor
"@trizum/analytics": patch
---

Reinvent mobile onboarding and single-step party creation

- Adds a first-launch mobile onboarding flow (`/onboarding`) with three selectable prototypes (`story`, `wizard`, and `sandbox`) covering feature education, Create/Join paths, and an optional trizum cloud sign-in finale.
- Redesigns party creation (`/new` and onboarding) into a more permissive single-step flow with quick presets, locale-aware default currency, optional collapsible description, clear "You" identity, and automatic membership registration — eliminating the two-step "Who are you?" detour for party creators.
- Allows invitees joining a creator-only party on `/party/$partyId/who` to add themselves as a new participant without overwriting existing members.
- Adds optional `placeholder` prop to `AppTextField` in `@trizum/ui` and updates `party_created` analytics documentation.
