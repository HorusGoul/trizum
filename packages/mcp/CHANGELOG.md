# @trizum/mcp

## 0.4.1

### Patch Changes

- Updated dependencies [[`2d81bf8`](https://github.com/HorusGoul/trizum/commit/2d81bf8f54f8b12e555c6f61e09f9618f6374573), [`2d81bf8`](https://github.com/HorusGoul/trizum/commit/2d81bf8f54f8b12e555c6f61e09f9618f6374573), [`2d81bf8`](https://github.com/HorusGoul/trizum/commit/2d81bf8f54f8b12e555c6f61e09f9618f6374573), [`2d81bf8`](https://github.com/HorusGoul/trizum/commit/2d81bf8f54f8b12e555c6f61e09f9618f6374573), [`2d81bf8`](https://github.com/HorusGoul/trizum/commit/2d81bf8f54f8b12e555c6f61e09f9618f6374573), [`2d81bf8`](https://github.com/HorusGoul/trizum/commit/2d81bf8f54f8b12e555c6f61e09f9618f6374573), [`2d81bf8`](https://github.com/HorusGoul/trizum/commit/2d81bf8f54f8b12e555c6f61e09f9618f6374573), [`a3d046b`](https://github.com/HorusGoul/trizum/commit/a3d046bdd1756fbe6af3f4865a4e73b115e19527), [`2d81bf8`](https://github.com/HorusGoul/trizum/commit/2d81bf8f54f8b12e555c6f61e09f9618f6374573), [`2d81bf8`](https://github.com/HorusGoul/trizum/commit/2d81bf8f54f8b12e555c6f61e09f9618f6374573)]:
  - @trizum/ui@0.6.0

## 0.4.0

### Minor Changes

- [#712](https://github.com/HorusGoul/trizum/pull/712) [`a2bfe27`](https://github.com/HorusGoul/trizum/commit/a2bfe27d8d20770b2f100bda1f806493c39215e9) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Distinguish debt settlements from cross-group debt transfers with `transferKind`

  - Persists an optional `transferKind` discriminator (`"settlement"`, `"cross-group-out"`, or `"cross-group-in"`) on new transfer expenses across direct settlements, cross-group debt transfers, and Tricount `BALANCE` imports while keeping `isTransfer: true` intact.
  - Preserves `isTransfer` and `transferKind` when editing transfer expenses so edited transfers stay excluded from party spending statistics.
  - Exposes optional `transferKind` on the MCP `get_expense` response when recorded on an expense.

### Patch Changes

- Updated dependencies [[`f43bcab`](https://github.com/HorusGoul/trizum/commit/f43bcab2cae4ba18802de539f6409c40436e8f6d), [`a6f2806`](https://github.com/HorusGoul/trizum/commit/a6f280644fb783f92c58b571414be6bce89c894d), [`891338f`](https://github.com/HorusGoul/trizum/commit/891338f9b3b4d3ba76bd9388aaf497a6458e8f61), [`09adc52`](https://github.com/HorusGoul/trizum/commit/09adc528e7ec6a07b420e55799dadf1040ebc51b), [`39515d1`](https://github.com/HorusGoul/trizum/commit/39515d1e81e78bfcaaf071450c0bbfed7db01981), [`cc77b39`](https://github.com/HorusGoul/trizum/commit/cc77b39b4c62a0ac274c92d6911ac9f09a821fe0), [`6722a9d`](https://github.com/HorusGoul/trizum/commit/6722a9ddbddd17ac09aee35c75a8fad94fb22b0d), [`fb68de4`](https://github.com/HorusGoul/trizum/commit/fb68de4bb456e05dddede46d869c0c7c0214b3c2)]:
  - @trizum/ui@0.5.0

## 0.3.2

### Patch Changes

- Updated dependencies [[`ae52ae6`](https://github.com/HorusGoul/trizum/commit/ae52ae671ff625059c93a3a180c13cc9b22e26be), [`ae52ae6`](https://github.com/HorusGoul/trizum/commit/ae52ae671ff625059c93a3a180c13cc9b22e26be), [`f909493`](https://github.com/HorusGoul/trizum/commit/f909493f3e09d0e3d30f368668f39197dbdb2b46)]:
  - @trizum/ui@0.4.0

## 0.3.1

### Patch Changes

- [#679](https://github.com/HorusGoul/trizum/pull/679) [`1bb423c`](https://github.com/HorusGoul/trizum/commit/1bb423cbd7d8e756666a1dcedc500be23d7df49a) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Restyle store screenshots, the Google Play feature graphic, the App Store header and search artwork, and the ChatGPT widget to match the app's monochrome design: black canvas, neutral shades, a single accent, and borderless rounded frames.
- Updated dependencies [[`1bb423c`](https://github.com/HorusGoul/trizum/commit/1bb423cbd7d8e756666a1dcedc500be23d7df49a)]:
  - @trizum/ui@0.3.0

## 0.3.0

### Minor Changes

- [#641](https://github.com/HorusGoul/trizum/pull/641) [`72c82a8`](https://github.com/HorusGoul/trizum/commit/72c82a889193caaabc3b194f650f5ccdf92bb16d) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Build a versioned ChatGPT directory submission ZIP from committed listing,
  review-case, MCP-connection and asset configuration. Reuse existing trizum brand
  images, derive the package version and release notes from the MCP release, and
  include a SHA-256 checksum. Attach both files to stable MCP GitHub releases.
  Validate the generated package locally without uploading to OpenAI; publisher
  verification, the demo recording and final submission remain portal steps.

## 0.2.0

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
