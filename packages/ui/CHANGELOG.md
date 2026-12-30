# @trizum/ui

## 0.6.0

### Minor Changes

- [#851](https://github.com/HorusGoul/trizum/pull/851) [`2d81bf8`](https://github.com/HorusGoul/trizum/commit/2d81bf8f54f8b12e555c6f61e09f9618f6374573) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Save a new expense from the Expenses tab to see it in the list. Cancel to return to the same scroll position.

  Open an expense to see the total, who paid and each person's share. Use Edit at the bottom of the screen to make changes. Back and Save stay in reach as you scroll through the editor. On phones, the header scrolls out of the way while the calculator is open.

- [#851](https://github.com/HorusGoul/trizum/pull/851) [`2d81bf8`](https://github.com/HorusGoul/trizum/commit/2d81bf8f54f8b12e555c6f61e09f9618f6374573) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Switch between Expenses and Balances from a floating bar at the bottom of a party. Each tab remembers where you were. The add button moves out of the way as you scroll down and returns when you scroll up.

  Tap the party title to open Party Settings and see the full name when it doesn’t fit in the header.

  Expenses are grouped by day and show who paid, the total, and the impact on your balance.

- [#851](https://github.com/HorusGoul/trizum/pull/851) [`2d81bf8`](https://github.com/HorusGoul/trizum/commit/2d81bf8f54f8b12e555c6f61e09f9618f6374573) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Keep Back and Save within reach as you scroll through party settings, participants, payments and other screens. Return to the same spot in Balances after changing party details or checking a payment.

  Save a template from the keyboard while the calculator is open and return directly to the template list.

### Patch Changes

- [#851](https://github.com/HorusGoul/trizum/pull/851) [`2d81bf8`](https://github.com/HorusGoul/trizum/commit/2d81bf8f54f8b12e555c6f61e09f9618f6374573) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Keep Join and Preview party visible above the phone keyboard when entering an invite or Tricount link.

- [#851](https://github.com/HorusGoul/trizum/pull/851) [`2d81bf8`](https://github.com/HorusGoul/trizum/commit/2d81bf8f54f8b12e555c6f61e09f9618f6374573) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Improve light mode contrast and soften the fade beneath scrolling headers. Show participant avatars in Paid by and open the picker in a bottom sheet on phones.

- [#851](https://github.com/HorusGoul/trizum/pull/851) [`2d81bf8`](https://github.com/HorusGoul/trizum/commit/2d81bf8f54f8b12e555c6f61e09f9618f6374573) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Switch between Parties and Profile on Home without losing your place in either tab. Use the plus button to create, join or import a party, and find archived parties below the list.

  Edit your local profile, manage payment methods and change preferences from Profile. Account keeps sign-in methods and device access separate from your local identity.

- [#851](https://github.com/HorusGoul/trizum/pull/851) [`2d81bf8`](https://github.com/HorusGoul/trizum/commit/2d81bf8f54f8b12e555c6f61e09f9618f6374573) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Soften shadows around floating navigation, menus and small controls in light and dark modes. Keep receipt controls readable and party header shadows visible while switching tabs.

- [#851](https://github.com/HorusGoul/trizum/pull/851) [`2d81bf8`](https://github.com/HorusGoul/trizum/commit/2d81bf8f54f8b12e555c6f61e09f9618f6374573) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Use draggable sheets for common phone actions, language, stats periods and expense checks. Search currencies in the expense editor, choose an accent with a full-width color slider and set up how to get paid directly from an empty profile. Improve dark onboarding, empty balances and missing expenses.

- [#854](https://github.com/HorusGoul/trizum/pull/854) [`a3d046b`](https://github.com/HorusGoul/trizum/commit/a3d046bdd1756fbe6af3f4865a4e73b115e19527) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Move the Add button above the tabs on Home when you have parties. Keep emoji visible in party titles and soften the blur behind the bottom tabs.

  Keep keyboard focus on the selected option when a menu or picker takes longer to open.

- [#851](https://github.com/HorusGoul/trizum/pull/851) [`2d81bf8`](https://github.com/HorusGoul/trizum/commit/2d81bf8f54f8b12e555c6f61e09f9618f6374573) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Fix a crash with names that start with or contain only spaces, trim names when they are saved, and show the stats range and Party Boost dates in the app's language

## 0.5.0

### Minor Changes

- [#739](https://github.com/HorusGoul/trizum/pull/739) [`a6f2806`](https://github.com/HorusGoul/trizum/commit/a6f280644fb783f92c58b571414be6bce89c894d) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Long-press an expense to edit, duplicate, or delete it. Deleting asks for confirmation. You can also duplicate a single-payer expense from its detail menu and review the copy with today's date before saving. Keyboard focus now stays visible around each expense in the list.

  Expenses with multiple payers keep their original contributions because the list and details menus hide Edit and Duplicate for them.

  On desktop, the expense menu button floats over the card on hover. The new `overlay` option for `ItemActions` keeps the full card width available for content.

- [#717](https://github.com/HorusGoul/trizum/pull/717) [`09adc52`](https://github.com/HorusGoul/trizum/commit/09adc528e7ec6a07b420e55799dadf1040ebc51b) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Bottom sheets now resize smoothly as details appear and scroll when content overflows. Long expense timelines grow as you scroll, up to full height. Scroll back to the start to return to the compact view.

- [#707](https://github.com/HorusGoul/trizum/pull/707) [`39515d1`](https://github.com/HorusGoul/trizum/commit/39515d1e81e78bfcaaf071450c0bbfed7db01981) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Create a party in one step and let invitees add themselves

  - Redesigns `/new` into a single-step form. A large emoji tile and a big, frameless party name lead the screen, with one-tap starters (Trip, Dinner, Flatmates, Road trip, Event) below. A grouped card holds the currency, which opens a sheet with popular currencies and a searchable list of all of them, and an optional description that expands in place. A "Who's in?" card lists you, with your name and a "You" badge, and anyone you add now; you can also invite people later. Pressing Enter in your name moves on to the friends. Typing in the "Add friend" row adds that friend and opens a new row below, every friend's name stays editable, and pasting "Ana, Ben" adds one row per name. The field being edited scrolls clear of the "Next" button pinned at the bottom.
  - Adds a review step: "Next" checks the form and opens a "Review party" sheet summarizing the emoji, name, description, currency, and everyone in the party, noting that the currency cannot be changed after creation while everything else can be updated later in party settings. "Create party" in the sheet creates it; closing the sheet goes back to editing.
  - Requires your name when creating a party, because everyone in it sees that name on expenses and balances. It is filled in from your profile, and a blank profile name is saved from it for next time.
  - Joins the creator to the new party automatically and opens it straight away, so creators no longer pass through "Who are you?".
  - Redesigns `/party/$partyId/who`: pick your name from the participant list, or, under "Not on the list?", choose "Join as someone new" to enter your name in a sheet and join as a new participant without changing existing members.
  - Lets a `ListBox` caller's `className` override its default styles, adds `disableScroll` on `ModalSheetContent` for self-scrolling lists, and makes the currency list scroll to the sheet's bottom edge with the safe-area padding inside the scroll area.
  - Adds an optional `placeholder` prop to `AppTextField` and updates the `party_created` and `party_joined` analytics descriptions.

- [#718](https://github.com/HorusGoul/trizum/pull/718) [`fb68de4`](https://github.com/HorusGoul/trizum/commit/fb68de4bb456e05dddede46d869c0c7c0214b3c2) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Add an `xs` pill button size to `@trizum/ui`, polish the "Viewing as" banner, participant badges, active-perspective balance row highlight, and identity-switch confirmation sheet, and ensure viewing-state updates propagate across kept-alive party screens.

### Patch Changes

- [#705](https://github.com/HorusGoul/trizum/pull/705) [`f43bcab`](https://github.com/HorusGoul/trizum/commit/f43bcab2cae4ba18802de539f6409c40436e8f6d) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Edit every amount with the calculator

  - Tapping or focusing an amount field always opens the calculator. The native keyboard and text selection no longer appear, and the calculator button inside each field is gone.
  - The calculator now also edits the exchange rate, keeping every decimal, and the amounts on the expense template screen.
  - The "Auto-open calculator" setting is removed from Settings and from the expense editor menu. Analytics drops `calculator_auto_open_enabled` and `calculator_auto_open_disabled`.
  - The calculator sheet can be dragged while its amount field has focus.
  - While its calculator is open, an amount keeps what you are entering when another device edits the same expense.

- [#722](https://github.com/HorusGoul/trizum/pull/722) [`891338f`](https://github.com/HorusGoul/trizum/commit/891338f9b3b4d3ba76bd9388aaf497a6458e8f61) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Keep the balances list moving smoothly during pull-to-refresh and return it without waiting for the browser to become idle.

- [#742](https://github.com/HorusGoul/trizum/pull/742) [`cc77b39`](https://github.com/HorusGoul/trizum/commit/cc77b39b4c62a0ac274c92d6911ac9f09a821fe0) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Expense and settings cards now return to full size when you go back after a quick click.

- [#721](https://github.com/HorusGoul/trizum/pull/721) [`6722a9d`](https://github.com/HorusGoul/trizum/commit/6722a9ddbddd17ac09aee35c75a8fad94fb22b0d) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Reduce layout work while resizing bottom sheets or dragging them past the screen edge.

## 0.4.0

### Minor Changes

- [#684](https://github.com/HorusGoul/trizum/pull/684) [`ae52ae6`](https://github.com/HorusGoul/trizum/commit/ae52ae671ff625059c93a3a180c13cc9b22e26be) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Reach the actions of party cards and payment methods with a mouse or keyboard: a three-dot menu appears on hover, a right click opens the same menu, and the button is always focusable. Payment methods on the pay screen gain this menu for copying details and opening the link. The menu now follows the input type instead of the window width. Sheets now take keyboard focus when they open, so Escape closes them and focus returns to where it was.

- [#684](https://github.com/HorusGoul/trizum/pull/684) [`ae52ae6`](https://github.com/HorusGoul/trizum/commit/ae52ae671ff625059c93a3a180c13cc9b22e26be) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Unify how pressable cards, rows, tiles, and button-styled links respond to hover, focus, and press. Destructive confirmation buttons now show hover and pressed feedback, the Premium banner no longer keeps its hover tint after a tap, and payment method rows show pressed feedback.

### Patch Changes

- [#696](https://github.com/HorusGoul/trizum/pull/696) [`f909493`](https://github.com/HorusGoul/trizum/commit/f909493f3e09d0e3d30f368668f39197dbdb2b46) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Show the check icon on the toast that confirms a payment was marked as paid. Toasts that follow a loading state, such as this one, lost their icon to the hidden loading spinner.

## 0.3.0

### Minor Changes

- [#679](https://github.com/HorusGoul/trizum/pull/679) [`1bb423c`](https://github.com/HorusGoul/trizum/commit/1bb423cbd7d8e756666a1dcedc500be23d7df49a) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Redesign the app with a monochrome look: black, white, and neutral surfaces with the accent color reserved for primary actions and details, borderless elevated surfaces, and rounder shapes.

## 0.2.0

### Minor Changes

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

### Patch Changes

- [#605](https://github.com/HorusGoul/trizum/pull/605) [`83b33f6`](https://github.com/HorusGoul/trizum/commit/83b33f669cf9e9ddef4477bae4e306721f81b890) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Add multiple ways to get paid: Bizum, bank transfer, PayPal, Revolut, Venmo, Cash App, and custom instructions. Share receiving details with your groups and open supported payment profiles from the payment screen. Existing Bizum contacts are preserved.

  Track requests to open payment links without collecting payment details or treating them as completed payments.

  Show payment service brand icons in the method picker, receiving details, and payment cards, using the shared offline SVG sprite, with consistently centered artwork.

  Keep the familiar Pay layout and present payment methods in compact cards with titles above their values, aligned service icons, descriptions, and one shared interaction tip. Give info alerts an accent-colored icon while keeping their text neutral. Display and copy profile handles while opening their full payment links. Keep direct links and hold-to-copy without opening the service. Remove copy icons while supporting standard keyboard copying, and keep Bizum phone numbers available to copy with a tap. Edit receiving details through tappable rows with an Edit action, muted example placeholders, and persistent desktop hints, add methods from a clearly styled button that opens shared mobile sheet actions or a desktop menu, and preview, copy, or remove methods from their action menus.

  Keep the empty receiving-method section compact and explain how group members use shared payment details to settle debts.

  Let blank receiving methods reopen for editing with one tap and remove them when saving. Show service-specific validation, including Bizum phone guidance without asking for a country code, show errors after leaving a field, and align payment-row icons with the add button.

  Support Enter and Space to copy non-link methods once, and preserve native copying of selected text within payment details.

- [#609](https://github.com/HorusGoul/trizum/pull/609) [`9bd67a2`](https://github.com/HorusGoul/trizum/commit/9bd67a240bdd3f9d5ef5bde4f43f5a47e049fbed) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Keep select menus at their trigger width from the first frame so they no longer shrink after opening. Align selected and truncated values to the start and reserve space for the chevron.

## 0.1.0

### Minor Changes

- [#597](https://github.com/HorusGoul/trizum/pull/597) [`a497628`](https://github.com/HorusGoul/trizum/commit/a497628071993570116cf18d876b0c1ddc2e2949) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Add the internal React design system package with copied PWA components, shared
  styles and fonts, Lingui catalogs, consumer-generated icons, and local Storybook.
  Compile package components and Storybook development source with the Vite React
  plugin’s React Compiler integration.
  The PWA continues to use its original components until follow-up migrations.

  Allow icon generation to exclude shared generated directories so catalog type
  files do not cause unused icons to be bundled by consumers.

### Patch Changes

- [#604](https://github.com/HorusGoul/trizum/pull/604) [`e202bf9`](https://github.com/HorusGoul/trizum/commit/e202bf9672a61a245d91af4d2c4a050c3209fc95) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Improve gallery flick dismissal and backdrop tracking, pull-to-refresh resistance and cancellation, calculator cursor dragging, and toast swipe direction. Respect reduced motion when gallery and refresh gestures settle.

  Allow shared and calculator sheets to stretch above their highest snap point with resistance and spring back on release.

  Stretch one continuous sheet surface, including its background, border, and shadow, to the screen edge during upward overdrag and spring-back. Keep the content and snap-point measurements unchanged.

  Align the calculator sheet and bottom fill across mobile widths, and restore the gallery backdrop when reopening during its exit animation.

  Start cold sheet openings from their measured height, synchronize backdrop visibility and progress, and use a gentler shared iOS-style opening curve.

  Keep repeated sheet openings animated, reverse interrupted closes without resetting position, and discard superseded transition completions.

  Continue gallery dismissals off-screen with release momentum, retain photos through exit fades, and let refresh pulls continue beyond the threshold with increasing resistance.

- [#611](https://github.com/HorusGoul/trizum/pull/611) [`6f6f7fc`](https://github.com/HorusGoul/trizum/commit/6f6f7fcfe8792b065ea0868e5754a040ab2d0119) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Move option selection checkmarks to the right with more space between the text and indicator, and align section headers with option labels.

- [#610](https://github.com/HorusGoul/trizum/pull/610) [`e523fd6`](https://github.com/HorusGoul/trizum/commit/e523fd6c19207184372ecd90c01c1b273f9e1839) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Restore left, right, and downward toast swipe dismissal and prevent toast text selection from interfering with gestures. Require deliberate travel or a clear flick to dismiss; small nudges and short slow drags snap back.
- Updated dependencies [[`a497628`](https://github.com/HorusGoul/trizum/commit/a497628071993570116cf18d876b0c1ddc2e2949)]:
  - @trizum/icon-sprite@1.1.0
