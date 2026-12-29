# Design language

Read this when styling application UI or design-system components. The app is
monochrome: black, white, and neutral shades carry the interface, and the
user's accent hue appears only where it earns attention. Surfaces are
borderless and generously rounded, in line with current iOS design.

Use the Tailwind `neutral` scale with explicit `dark:` variants. The `accent`
scale follows the user's chosen hue at runtime.

## Color

| Role                                                   | Light                     | Dark                      |
| ------------------------------------------------------ | ------------------------- | ------------------------- |
| Canvas (page background)                               | `bg-neutral-50`           | `dark:bg-black`           |
| Surface (cards, grouped lists) — use `surface`         | white                     | `neutral-900`             |
| Fill inside a surface (chips, wells, nested rows)      | `bg-neutral-100`          | `dark:bg-neutral-800`     |
| Overlay (menus, popovers, dialogs) — `surface-overlay` | white                     | `neutral-800`             |
| Sheet — use `surface`                                  | white                     | `neutral-900`             |
| Hover / pressed tint on any surface                    | `bg-neutral-950/5`, `/10` | `dark:bg-white/10`, `/15` |
| Primary text                                           | `text-neutral-950`        | `dark:text-neutral-50`    |
| Secondary text                                         | `text-neutral-600`        | `dark:text-neutral-400`   |
| Tertiary text, placeholders, disabled                  | `text-neutral-400`        | `dark:text-neutral-500`   |

Use `bg-(--canvas-fill)` for page backgrounds so the stack and fading headers
share the same canvas color.

Surfaces separate by shade, not by shadow, the way iOS system backgrounds do: a
white card on the grey canvas, a grey fill on a white card. Sheets and overlays
are white in light mode, so anything nested in them uses the fill shade
(`bg-neutral-100`) instead of white. In dark mode, step one shade up for nested
surfaces: cards in a dark sheet use `dark:bg-neutral-800`, fills inside those
use `dark:bg-neutral-700`. Pure black is reserved for the canvas.

### Where accent belongs

- Primary actions: `Button`/`IconButton` with `color="accent"`, the main call to
  action of a screen or sheet. One per view where possible.
- Inline links in prose.
- Selected and checked state of controls: switch, checkbox, radio, selected
  calendar day, the active tab indicator, sliders, and progress bars.
- Focus rings (`ring-accent-500 dark:ring-accent-400`) and the text caret.
- Small details that mark "you" or "current": a badge, a dot, a single icon.

Everything else is neutral: backgrounds, cards, headers, body text, icons,
secondary buttons, dividers, skeletons, empty states, and decorative gradients.
Do not tint surfaces or text with accent. Secondary actions use
`color="neutral"` (soft neutral fill) or `color="transparent"`.

`success`, `warning`, and `danger` keep their meaning for money direction,
validation, and destructive actions. Avatars keep their own palette.

## Borders and elevation

Do not draw borders around containers, cards, fields, buttons, or overlays.
Resting surfaces (cards, grouped lists, fields, buttons) carry no shadow in
either mode; the shade steps above separate them. Shadows are reserved for
layers that float above the page:

- `shadow-compact`: switch and color thumbs, photo removal buttons and other
  small controls that sit on a track or image.
- `shadow-raised`: floating actions, glass navigation, sticky bars and dragged items.
- `shadow-overlay`: anything that overlaps other UI — menus, popovers, select
  lists, tooltips, toasts, dialogs, and sheets.

In dark mode, raised controls and overlays get a faint top highlight so a menu
stays distinct from the card it covers. Because of this,
never pair them with `dark:shadow-none`. An overlay must always be a different
shade from what it can cover.

Anything anchored to a trigger opens and closes with the `overlay-motion`
utility, which `Popover` and `Tooltip` from `@trizum/ui` already apply. Put a
`Menu` inside that `Popover`, not React Aria's unstyled one: the popover owns
the surface, the shadow, the motion, and the content-sized width. The
`trizum-design/prefer-design-system-components` lint rule rejects app imports
from `react-aria-components` of the components in its list in
`tools/oxlint/design/rules`. The list does not yet cover every wrapper, such as
buttons and text inputs; add a component once no call site needs the unstyled
one.

Write surfaces with the surface utilities, never the raw background pair:

- `surface`: cards, grouped lists, and sheets (white, `neutral-900` in dark).
- `surface-overlay`: menus, popovers, dialogs, and toasts (white, `neutral-800`
  in dark).

Both paint the background and set the inherited `--field-fill` variable, so
fields and field-like controls nested inside switch from white to the grey fill
on their own and never need an edge to stay visible. Do not add rings or shadows
to fields. A single `bg-*` utility beside a surface utility still overrides its
background, which is how hover and pressed states work. The
`trizum-design/prefer-surface-utility` lint rule rejects
`bg-white dark:bg-neutral-900` and `bg-white dark:bg-neutral-800` and can fix
them automatically.

Secondary actions use `color="neutral"`. Reserve `color="input-like"` for
triggers that behave like a field, such as a picker button.

Rows inside a grouped list may be separated by a hairline:
`divide-y divide-neutral-950/5 dark:divide-white/10`. Prefer spacing where it
reads well enough. Dashed outlines for drop targets and focus rings are not
borders in this sense.

## Shape

Round more than feels necessary, and keep nested radii concentric (inner radius
= outer radius − padding).

| Element                                          | Radius                       |
| ------------------------------------------------ | ---------------------------- |
| Buttons, icon buttons, chips, badges, tabs       | `rounded-full`               |
| Cards, grouped lists, dialogs, menus, popovers   | `rounded-3xl`                |
| Fields, selects, rows inside menus, small cards  | `rounded-2xl`                |
| Sheets                                           | `rounded-t-[2rem]`           |
| Small controls (checkbox, tiny tags, thumbnails) | `rounded-lg` or `rounded-xl` |

Nothing interactive uses a radius below `rounded-lg`. First and last rows of a
grouped list inherit the group's radius through `overflow-hidden` on the group.

## Pressable elements

Anything the user presses takes one of these appearances, so feedback, focus,
and disabled states stay the same everywhere. Most have a button form for
actions and a link form for navigation.

Press feedback has two parts. The scale follows the finger: it always plays,
even on a quick tap, and springs back on release. The tint follows the state:
it also stays on while a button holds its menu or popover open. Reduced motion
keeps the tint and drops the scale. On a row, only the content scales: the tint
keeps covering the whole row, so it never pulls away from the surface's edges.

| Appearance                         | Action                 | Navigation   |
| ---------------------------------- | ---------------------- | ------------ |
| Pill                               | `Button`, `IconButton` | `ButtonLink` |
| Standalone card on the canvas      | `CardButton`           | `CardLink`   |
| Region inside a surface or a group | `RowButton`            | `RowLink`    |
| Filled tile inside a surface       | `TileButton`           |              |
| Link written inline in prose       | `TextButton`           | native `<a>` |
| Status with details behind it      | `AlertButton`          |              |

- Pills take `color` and `size` (`xs`, `sm`, `md`, `lg`). Use `color="danger"` for
  destructive confirmations and `color="raised"` for a control that floats over
  other content. Pass `className` for layout only (width, margin, gap, font
  weight), never to change the height, radius, or fill. `IconButton` is the
  exception for size: it has no `size` option, so set its width and height
  through `className` when the default 40px does not fit.
- Cards paint their own `surface`. Rows do not: the surface around them paints
  the background, and the caller sets padding, layout, and radius. A row can
  also wrap media, such as a photo thumbnail.
- Tiles are `Button` with the field radius, for stacked or multi-line content:
  upload tiles, picker triggers, keypad keys, store rows. `size` sets a minimum
  height. Use `color="neutral-strong"` for a tile that needs more weight than
  its neighbours, such as an operator key.
- `AlertButton` is a pressable `Alert` with the same variants. Use `Alert` for
  the same message when there is nothing to open.
- The link forms take a typed router destination or an absolute `http`,
  `https`, or `mailto` URL. Add `target="_blank"` and `rel` for external URLs.
- Do not import `Button` or `Link` from `react-aria-components` in application
  code. A control that fits none of these appearances and appears more than
  once belongs in `@trizum/ui` as its own named component.
- Wrap a card or row in `ItemActions` to give it secondary actions. Declare the
  actions once: a mouse gets a three-dot menu on hover and on right click, the
  keyboard can always reach the button, and touch opens a sheet on long press.
  `ItemActions` places and sizes the button; never position one by hand.
- `CardButton`, `CardLink`, `RowButton`, and `RowLink` also take `onLongPress`
  and `onLongPressRelease` directly, for a hold that is a shortcut and not a
  list of actions. A long press is a touch gesture only: pair it with
  `ItemActions` or another visible control so a mouse and a keyboard can reach
  the same thing.
