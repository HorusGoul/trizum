# @trizum/analytics

## 1.4.0

### Minor Changes

- [#702](https://github.com/HorusGoul/trizum/pull/702) [`3219b6b`](https://github.com/HorusGoul/trizum/commit/3219b6bb120173f6226fab750544dbc88aaeed44) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Add a version-based forced update

  - The app reads the `forceUpdateUpToVersion` cutoff and the Worker build version from `POST /api/flags`. Clients at or below that version must update when a newer version is available to them. An empty value turns forced updates off.
  - Only the launch check can show the screen, so it never interrupts a form in progress. Later checks can only clear it.
  - Android installs from outside Google Play are asked to download the newest version from wherever they got the app, with a link to GitHub. This applies only once that release has an APK attached. Play installs that cannot run the in-app flow, or have no Play services, open the Play listing. These updates also appear in the existing "Update available" button.
  - iPhones whose iOS is too old for the newest version are asked to update iOS first, and are no longer offered an App Store update they can't install.
  - Analytics adds `forced_update_shown` and `forced_update_requested`, which send only the app version and platform.

- [#716](https://github.com/HorusGoul/trizum/pull/716) [`8fa2950`](https://github.com/HorusGoul/trizum/commit/8fa295054f6844034c36dd3572740bd8c1e66f84) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Add backwards-compatible Party and Expense Timeline with deleted expense restore

  - Adds a compact Timeline view in the Party overflow menu (`/party/$partyId/timeline`) with day-grouped filters (`All`, `Edits`, `Deleted`, `People`), field-level edit diffs, and deleted expense snapshot inspection with one-tap restore.
  - Adds a per-expense Timeline trigger row and history sheet inside Expense Detail with inline expandable diffs and full `created → edited → deleted → restored` continuity.
  - Stores timeline history in optional, append-only Automerge `PartyTimelineChunk` documents (`timelineChunkRefs`) while keeping physical `deleteAt()` deletions and existing `calculateExpenseHash` inputs intact for full backwards compatibility with older clients.
  - Tracks simultaneous `__editCopy` collaborators (`Sofia & Mateo edited…`), coalesces sequential same-actor edits within 5 minutes at read time, and deduplicates concurrent offline restores safely.

- [#710](https://github.com/HorusGoul/trizum/pull/710) [`a823aa3`](https://github.com/HorusGoul/trizum/commit/a823aa3a96af1d3e07d5f2d22862f7abea2f5908) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Add per-group 2026 Wrapped year-in-review story behind the `wrapped2026` feature flag

  - Adds a year-isolated `/party/$partyId/wrapped/$year` story experience with a lazy-loaded 2026 risograph edition, live year-end split-flap countdown before January 1, and interactive 1080×1920 story card sharing.
  - Adds native Android and iOS share/save-to-photos bridge plugins (`NativeMediaSharePlugin`) for exporting Wrapped story cards directly to the device gallery or share sheet.
  - Adds privacy-safe analytics events for Wrapped card sharing and saving.

### Patch Changes

- [#705](https://github.com/HorusGoul/trizum/pull/705) [`f43bcab`](https://github.com/HorusGoul/trizum/commit/f43bcab2cae4ba18802de539f6409c40436e8f6d) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Edit every amount with the calculator

  - Tapping or focusing an amount field always opens the calculator. The native keyboard and text selection no longer appear, and the calculator button inside each field is gone.
  - The calculator now also edits the exchange rate, keeping every decimal, and the amounts on the expense template screen.
  - The "Auto-open calculator" setting is removed from Settings and from the expense editor menu. Analytics drops `calculator_auto_open_enabled` and `calculator_auto_open_disabled`.
  - The calculator sheet can be dragged while its amount field has focus.
  - While its calculator is open, an amount keeps what you are entering when another device edits the same expense.

- [#707](https://github.com/HorusGoul/trizum/pull/707) [`39515d1`](https://github.com/HorusGoul/trizum/commit/39515d1e81e78bfcaaf071450c0bbfed7db01981) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Create a party in one step and let invitees add themselves

  - Redesigns `/new` into a single-step form. A large emoji tile and a big, frameless party name lead the screen, with one-tap starters (Trip, Dinner, Flatmates, Road trip, Event) below. A grouped card holds the currency, which opens a sheet with popular currencies and a searchable list of all of them, and an optional description that expands in place. A "Who's in?" card lists you, with your name and a "You" badge, and anyone you add now; you can also invite people later. Pressing Enter in your name moves on to the friends. Typing in the "Add friend" row adds that friend and opens a new row below, every friend's name stays editable, and pasting "Ana, Ben" adds one row per name. The field being edited scrolls clear of the "Next" button pinned at the bottom.
  - Adds a review step: "Next" checks the form and opens a "Review party" sheet summarizing the emoji, name, description, currency, and everyone in the party, noting that the currency cannot be changed after creation while everything else can be updated later in party settings. "Create party" in the sheet creates it; closing the sheet goes back to editing.
  - Requires your name when creating a party, because everyone in it sees that name on expenses and balances. It is filled in from your profile, and a blank profile name is saved from it for next time.
  - Joins the creator to the new party automatically and opens it straight away, so creators no longer pass through "Who are you?".
  - Redesigns `/party/$partyId/who`: pick your name from the participant list, or, under "Not on the list?", choose "Join as someone new" to enter your name in a sheet and join as a new participant without changing existing members.
  - Lets a `ListBox` caller's `className` override its default styles, adds `disableScroll` on `ModalSheetContent` for self-scrolling lists, and makes the currency list scroll to the sheet's bottom edge with the safe-area padding inside the scroll area.
  - Adds an optional `placeholder` prop to `AppTextField` and updates the `party_created` and `party_joined` analytics descriptions.

## 1.3.0

### Minor Changes

- [#592](https://github.com/HorusGoul/trizum/pull/592) [`90d588b`](https://github.com/HorusGoul/trizum/commit/90d588b24781e1854417fd42a4d12f3f835a8171) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Add an anonymous ChatGPT app and MCP endpoint for creating and managing shared
  expense groups without signing in. Support party details, participant additions,
  renaming and archival/restoration, plus expense reads, creation, edits and deletion.
  Reuse existing Automerge models, money and expense helpers, and balance calculation.

  Execute MCP tools directly through on-demand Automerge sync, without D1 access,
  request IDs, signed tokens, preparation calls or retry bookkeeping. Repeated
  creations produce separate groups or expenses. Existing reads and version-checked
  expense deletion let agents inspect and resolve unwanted duplicates. Keep edge
  write limits and count anonymous completed tool actions through shared analytics.
  Remove the experimental retry table with migration 0008 while preserving the
  already-applied 0007 migration in history, and remove its cleanup schedule.

  Publish independent expense and balance documents before linking them to the
  group, preserving concurrent additions. Patch existing records without replacing
  identities, attachments, custom splits or unspecified fields. Return a known group
  link when a new party's sync acknowledgement cannot be confirmed.
  Support creating expenses in different currencies using shared web reference-rate
  lookup and edge caching, or a user-supplied exchange rate. Reuse PWA conversion,
  rounding and split helpers, keeping balances in the party currency while saving
  original amounts and shares. Expose saved conversion details on expense reads.
  Reject missing or invalid conversions before publishing expense documents.
  Preserve conversion metadata during name/date edits and direct financial edits
  of converted expenses to trizum. Preserve participant payment methods during
  renaming and archival/restoration. Integrate with the shared Worker telemetry
  entry point while retaining independent receipt and MCP rate limits.

  Build the embedded widget with shared trizum UI components, fonts, icons and theme
  colors. Follow host light/dark themes, keep previously published widget URLs
  readable, embed all assets, and include responsive padding in host height
  measurements. Use host-mediated navigation and a copyable fallback.
  Describe the widget's contents to ChatGPT and request brief confirmations without
  duplicating its balances, expenses and links in the assistant response. Retain
  text summaries for explicit requests and clients without widget support.
  Return presentation guidance alongside successful party results instead of a
  second JSON copy, preserving the full structured data for follow-up actions.

  Return canonical app-associated invite URLs from all MCP hosts. Installed apps can
  open directly; browser visitors receive app-download or web choices on a separate
  custom domain hosted by the same Worker. Identify the download page with the
  sign-in screen's small logo treatment beside the lowercase trizum name and a
  "Your party is ready" heading, localized in English and Spanish.
  Use consistent Grupo terminology in the Spanish download-page copy and document
  the direct mutation tools' rate limits without obsolete signing requirements.
  Space the branding, headings and sections consistently, with a
  separate emoji gap and aligned wrapping for long group names. Keep mobile content
  near the top with comfortable padding. Preserve the party through desktop QR codes, invite copying
  and the existing web join flow. Track only approved campaign labels under existing
  analytics privacy gates, with no deferred-install tracking.

## 1.2.0

### Minor Changes

- [#605](https://github.com/HorusGoul/trizum/pull/605) [`83b33f6`](https://github.com/HorusGoul/trizum/commit/83b33f669cf9e9ddef4477bae4e306721f81b890) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Add multiple ways to get paid: Bizum, bank transfer, PayPal, Revolut, Venmo, Cash App, and custom instructions. Share receiving details with your groups and open supported payment profiles from the payment screen. Existing Bizum contacts are preserved.

  Track requests to open payment links without collecting payment details or treating them as completed payments.

  Show payment service brand icons in the method picker, receiving details, and payment cards, using the shared offline SVG sprite, with consistently centered artwork.

  Keep the familiar Pay layout and present payment methods in compact cards with titles above their values, aligned service icons, descriptions, and one shared interaction tip. Give info alerts an accent-colored icon while keeping their text neutral. Display and copy profile handles while opening their full payment links. Keep direct links and hold-to-copy without opening the service. Remove copy icons while supporting standard keyboard copying, and keep Bizum phone numbers available to copy with a tap. Edit receiving details through tappable rows with an Edit action, muted example placeholders, and persistent desktop hints, add methods from a clearly styled button that opens shared mobile sheet actions or a desktop menu, and preview, copy, or remove methods from their action menus.

  Keep the empty receiving-method section compact and explain how group members use shared payment details to settle debts.

  Let blank receiving methods reopen for editing with one tap and remove them when saving. Show service-specific validation, including Bizum phone guidance without asking for a country code, show errors after leaving a field, and align payment-row icons with the add button.

  Support Enter and Space to copy non-link methods once, and preserve native copying of selected text within payment details.

### Patch Changes

- [#608](https://github.com/HorusGoul/trizum/pull/608) [`d46dd8a`](https://github.com/HorusGoul/trizum/commit/d46dd8af9bf13789cf7f839f923efacaf7ac66ba) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Add receipt suggestions for Boosted parties. Receipt photos are analyzed by a protected Cloudflare endpoint that returns the merchant, final total, printed or inferred currency, and item lines. Review and accept title, total, or currency suggestions in the expense editor while attachments continue syncing.

  Expense titles describe the purchased items or activity, preferring the receipt's language and offering an app-language alternative when useful, with the merchant name as a fallback. Analysis stays quiet until suggestions are ready; failures keep the receipt and manual editor usable without notifications.

  Choose a receipt title from horizontally scrollable options before accepting it. A gradient border with a circling highlight stays inside each receipt photo while analysis runs, with a static border for reduced motion. The remove button stays above the scanning highlight.

  Inset suggestion rows use input-style borders aligned with the sheet content, vertically centered icons, and checkboxes on the right. Reusable sheet choices share press, hover, and focus feedback with sheet actions. Title chips are visually compact while keeping comfortable touch targets.

  Receipt titles consider the printed transaction time and local context before suggesting a meal, with neutral item or category titles when the meal is uncertain.

  Browser and Android Back dismiss the top shared sheet before navigating, preserving the underlying expense draft. Sheet registration is automatic through the app's UI provider, respects non-dismissible sheets, and leaves no extra Back step after closing.

  Skip the suggestions sheet when neither the title, total, nor currency can be changed, including matching values, protected manual edits, or an inapplicable total. Empty results do not block other usable receipt suggestions or count as user discards.

  Offer an explicit, initially selected expense-currency choice when a different currency is supported by the receipt. Prefer printed codes and markers; otherwise combine address, region, phone, tax, domain and language clues generically, with independent image verification. Keep the currency choice compact with a Currency label and the currency code/name; retain printed or inferred evidence in the API response. Applying a foreign total requires accepting its currency; use the editor's exchange-rate flow and keep the party currency unchanged.

  Verify Gemma's candidates against the original image with Clef before offering suggestions. Check titles, merchant, final total, currency evidence, and items independently; omit uncertain fields and keep failures silent. Both models receive the party currency only as verification context, never as evidence of the receipt currency.

  Prepare receipt analysis images in the Worker using the private Images binding. Accept uploads up to 8 MiB, preserve aspect ratio, and enforce image dimensions and a 4 MiB encoded limit before either model runs. Keep the saved attachment unchanged and processing failures silent.

  Keep ordinary receipt suggestions when Clef selects a strictly winning supported decision, rather than rejecting clear receipts through an uncalibrated 0.95 cutoff. Printed markers remain checked literally, while contextual currency inferences retain their source and supporting clues.

  Handle browser Back at the first app entry as well as SPA entries, preserving the open editor and draft. Consume the temporary guard on ordinary close, unmount, and route navigation; recover an orphaned guard after a document reload; cover cross-document navigation in Chromium and WebKit.

  Let the expense editor skip item transcription it does not use, so suggestions can appear sooner. Full endpoint requests still include item details by default, and every proposed title, total and currency keeps independent image verification. Expose numeric stage timings to distinguish inference, access checks and image preparation without receipt data.

## 1.1.1

### Patch Changes

- [#587](https://github.com/HorusGoul/trizum/pull/587) [`16ba80f`](https://github.com/HorusGoul/trizum/commit/16ba80f38f2e85615180c09071a2048836406a8d) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Exclude automated browsers from usage analytics and prevent store screenshot captures from sending production analytics requests.

## 1.1.0

### Minor Changes

- [#476](https://github.com/HorusGoul/trizum/pull/476) [`a637690`](https://github.com/HorusGoul/trizum/commit/a63769028e562dcf4f0a190ff5e9521b8190b470) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Add privacy-aware InsightFlare pageviews and feature usage events with an immediate Settings opt-out. Honor browser privacy signals, redact all dynamic route identifiers, and exclude personal and financial data from analytics payloads.

  Cover group management, expenses and templates, imports, sharing, editing tools, cloud accounts, and Premium flows with documented custom events. Distinguish successful operations from external-flow requests, cancellations, and failures.

  Buffer sanitized startup events briefly until preferences load. Sync a random telemetryId with the party list and reuse it for analytics, Sentry, and PWA logs, honoring opt-out and browser privacy signals. Disclose cross-device correlation in the privacy policy.

  Proxy analytics through trizum's API with a Cloudflare service binding, preserving visitor metadata and supporting native CORS with readable responses.

  Keep the Settings analytics description concise and preserve bottom spacing above device safe areas.
