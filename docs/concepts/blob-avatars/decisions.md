# trizum — Custom Animated Blob Avatars: Decisions & Product Direction

## Confirmed Decisions

1. **Character Style (Locked — v2 Graphic Blobs)**
   - Simple, smoothly morphing organic contours (`orb`, `pebble`, `pill`, `amoeba`, `arch`, `squircle`) — no cartoon outlines, no glossy bubble highlights, no drop shadows.
   - **Basic 2-stop directional gradients by default** (`cobalt`, `coral`, `mint`, `violet`, `amber`, `cyan`, `lime`, `slate`).
   - **Optional graphic skins** layered over the gradient (`none` default, `stripes`, `dots`, `check`, `topo`, `chrome`, `split`, `grid`).
   - **Expressive pair of eyes, no forced mouths** (`pills`, `classic`, `sly`, `wide`, `focused`, `googly`, plus opt-in `happy`).
   - **Accessories & variants** covering deadpan/cool/quirky as well as opt-in cute:
     - Hats: `none`, `cap`, `beanie`, `bucket`, `crown`, `horns`, `sprout`
     - Glasses: `none`, `shades`, `visor`, `round`, `pixel`, `monocle`, `heart`
     - Extras: `none`, `headphones`, `mustache`, `bandaid`, `piercing`, `bowtie`, `blush`
   - High-contrast dark-mode accessory fills so silhouettes remain legible on `#000000` and `#171717` at `20px–160px`.

2. **Avatar Photos Dropped (Locked)**
   - Remove camera capture and photo gallery upload from `AvatarPicker` / Settings and remove `Blob | Photo` toggle from **Blob Studio**.
   - Every participant renders a blob avatar: either their customized `avatar` spec or a deterministic basic-gradient default blob derived from their participant ID / name.
   - Keep `avatarId?: MediaFile["id"] | null` as `@deprecated` optional metadata on Automerge schemas (`PartyList`, `PartyParticipant`, `migrationParticipantSchema`) so legacy documents load and sync without errors; stop reading/rendering photo URLs for avatars. (Receipt/expense media uploads in `ExpenseEditor` remain completely untouched.)

3. **Surface Scope: Existing Avatar Surfaces Only (Locked)**
   Only the 5 surfaces that already display a participant avatar today will render blob avatars:
   1. **Settings (`packages/pwa/src/routes/settings.tsx` & `AvatarPicker.tsx`)** — Live breathing blob preview + `Customize blob` (opens `ModalSheet` Blob Studio with persistent 8-color basic gradient rail, 6 category tabs, poke/gaze physics, and Lock + Remix) + quick `Remix` tile.
   2. **Realtime Expense Editor Presence (`packages/pwa/src/components/RealtimeExpenseEditorPresence.tsx`)** — Upgrade `Bubble` from `20×20` initial/photo circles to animated peeking graphic blobs looking down at the edited field (removes `<Suspense>` / `useMediaFile` overhead).
   3. **Party Stats (`packages/pwa/src/components/PartyStatsView.tsx`)** — Upgrade `StatsParticipantAvatar` on the `#1 / #2 / #3` podium (with subtle rank-aware gaze) and the full participant ranking list.
   4. **Transfer Debt (`packages/pwa/src/routes/party_.$partyId.transfer-debt/-components/TransferParticipantAvatar.tsx`)** — Upgrade avatars in `DestinationParticipantCard` and `ReviewPartyRow` (removes `<Suspense>` / `useMediaFile`).
   5. **New Party Composer & Participant Rows (`packages/pwa/src/components/PartyCreationComposer.tsx`, `FriendRows.tsx`, `PartyParticipantRow.tsx`, & `InitialAvatar.tsx`)** — Show the creator's saved blob on their row and deterministic basic-gradient blobs for added/existing participants.

   _Out of scope for this wave:_ `Balances`, `BalanceActionItem`, `Who are you?`, `PartyListCard`, `ExpenseItem`, `ExpenseDetail` (`PaidBy` / `Shares`), and `ExpenseEditor` split rows.

---

## Automerge Data Model & Architecture Contract

```ts
export interface BlobAvatarSpec {
  v: 1;
  shape: "orb" | "pebble" | "pill" | "amoeba" | "arch" | "squircle";
  color: "cobalt" | "coral" | "mint" | "violet" | "amber" | "cyan" | "lime" | "slate";
  skin?: "none" | "stripes" | "dots" | "check" | "topo" | "chrome" | "split" | "grid";
  eyes: "pills" | "classic" | "sly" | "wide" | "focused" | "googly" | "happy";
  hat?: "none" | "cap" | "beanie" | "bucket" | "crown" | "horns" | "sprout";
  glasses?: "none" | "shades" | "visor" | "round" | "pixel" | "monocle" | "heart";
  extra?: "none" | "headphones" | "mustache" | "bandaid" | "piercing" | "bowtie" | "blush";
}
```

- **Storage:** Optional `avatar?: BlobAvatarSpec` (~115 B plain JSON) on `PartyList` and `PartyParticipant` (cloned via a `cloneBlobAvatar()` helper whenever copied between Automerge documents in `usePartyList.updateSettings`, `createParty`, `joinParty`, and `useParty.setParticipantDetails` to avoid Automerge proxy-reuse errors).
- **Shared UI (`@trizum/ui`):**
  - Export `BlobAvatar` (plus `getDefaultBlobAvatar(seed: string)`) from `@trizum/ui/BlobAvatar` (and integrate cleanly with `@trizum/ui/Avatar` or replace call sites directly).
  - Respect `prefers-reduced-motion: reduce` (freeze contour wobble/blink into crisp static SVG) and pause off-screen/ambient loops when hidden or in dense lists (`animated?: boolean`).
- **Validation & Testing:**
  - Real Automerge round-trip persistence tests for `PartyList`, `Party`, `createParty`, `joinParty`, and `updateSettings` (per `automerge-testing` skill).
  - `vp run lingui:extract` for all new user-facing copy in `@trizum/ui` and `@trizum/pwa`.
  - Check `packages/analytics/src/events.ts` before adding/updating avatar analytics events (`avatar_selected` / `avatar_randomized`).

---

## Undecided Micro-Calls (Safe Defaults Chosen)

- **`InitialAvatar` in `PartyCreationComposer`:** Included in scope (it displays participant avatars today); default plan swaps it to live/seeded `BlobAvatar` (static while typing) unless you prefer keeping neutral initials exclusively in the creation draft.
- **Presence bubble size:** Upgrade `RealtimeExpenseEditorPresence` bubble from `20px` (`h-5 w-5`) to `28px` (`size-7`) peeking above the focused field border so eyes + hats stay unmistakably legible without obstructing field text.
- **Catalog gating:** Keep all 6 shapes, 8 gradients, 7 skins, 7 eyes, 6 hats, 6 glasses, and 6 extras free for all users in v1.

---

## Reference Visuals

- Cast & 26px legibility check: `./v2-cast.png`
- Interactive prototype: `./prototype.html`
- Storyboard: `./storyboard.png`
- 60 fps walkthrough: `./walkthrough.mp4`
