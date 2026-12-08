---
"@trizum/pwa": minor
"@trizum/ui": minor
"@trizum/analytics": patch
---

Create a party in one step and let invitees add themselves

- Redesigns `/new` into a single-step form. A large emoji tile and a big, frameless party name lead the screen, with one-tap starters (Trip, Dinner, Flatmates, Road trip, Event) below. A grouped card holds the currency, which opens a sheet with popular currencies and a searchable list of all of them, and an optional description that expands in place. A "Who's in?" card lists you, with your name and a "You" badge, and anyone you add now; you can also invite people later. Typing in the "Add friend" row adds that friend and opens a new row below, every friend's name stays editable, and pasting "Ana, Ben" adds one row per name. "Create party" stays pinned at the bottom.
- Requires your name when creating a party, because everyone in it sees that name on expenses and balances. It is filled in from your profile, and a blank profile name is saved from it for next time.
- Joins the creator to the new party automatically and opens it straight away, so creators no longer pass through "Who are you?".
- Redesigns `/party/$partyId/who`: pick your name from the participant list, or, under "Not on the list?", choose "Join as someone new" to enter your name in a sheet and join as a new participant without changing existing members.
- Adds an optional `placeholder` prop to `AppTextField` and updates the `party_created` and `party_joined` analytics descriptions.
