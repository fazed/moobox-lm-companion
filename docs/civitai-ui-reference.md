# Civitai UI reference

Measured tokens from Civitai's model page, for UI that sits next to Civitai's
own components (the LoRA Manager panel in `src/content/model-panel.ts` and
`PANEL_CSS` in `src/content/styles.ts`).

Measured on 2026-11-21 with `getComputedStyle` on
`https://civitai.com/models/58390` (logged out, desktop width 1440px; the
sidebar column is 339.33px wide). The `civitai.red` model pages need an account
to render, so they were not measured; both run the same front end. Light values
were read by setting `data-mantine-color-scheme="light"` on `<html>` locally
(the site's own toggle needs an account).

Civitai is built on Mantine v7 plus its own design-system classes
(`data-civitai-ui="button" | "badge" | "tooltip"`). `--mantine-scale` is `1`.

## Colour tokens

| Role | CSS variable | Dark | Light |
| --- | --- | --- | --- |
| Text | `--mantine-color-text` | `#C1C2C5` | `#222` |
| Dimmed text (labels, "1 variant available") | `--mantine-color-dimmed` | `#8c8fa3` (Civitai's dark-2, not Mantine's `#909296`) | `#868e96` |
| Page body | `--mantine-color-body` | `#1A1B1E` | `#fefefe` |
| Card surface (Card/Paper) | `--mantine-color-default` | `#25262B` | `#fefefe` |
| Row hover | `--mantine-color-default-hover` | `#2C2E33` | `#f8f9fa` |
| Card border + dividers | `--mantine-color-dark-4` / `--mantine-color-gray-3` | `#373A40` | `#dee2e6` |
| Input border (checkbox) | `--mantine-color-default-border` | `#373A40` | `#ced4da` |
| Link | `--mantine-color-anchor` | `#4DABF7` | `#228BE6` |
| Primary fill (checked checkbox, focus ring) | `--mantine-primary-color-filled` | `#1971C2` | `#228BE6` |
| Error | `--mantine-color-error` | `#e03131` | `#fa5252` |
| White (tick) | `--mantine-color-white` | `#fefefe` | `#fefefe` |
| Status green text | `--mantine-color-green-text` | `#69DB7C` | `#40C057` |
| Status blue text | `--mantine-color-blue-text` | `#4DABF7` | `#228BE6` |
| Status orange text | `--mantine-color-orange-text` | `#ffa94d` | `#fd7e14` |
| Status red text | `--mantine-color-red-text` | `#ff8787` | `#fa5252` |

Card border is Mantine Paper's `light-dark(gray-3, dark-4)`, which is *not*
`--mantine-color-default-border` in light (`#ced4da`). Use
`light-dark(var(--mantine-color-gray-3, #dee2e6), var(--mantine-color-dark-4, #373a40))`;
Civitai sets `color-scheme` on `<html>`, so `light-dark()` works inside our
shadow root (`:host { color-scheme: inherit }`).

"Light" variant pairs (`--mantine-color-<c>-light` background /
`--mantine-color-<c>-light-color` text):

| Colour | Dark bg / text | Light bg / text |
| --- | --- | --- |
| gray | `#878f9726` / `#dee2e6` | `#878f971a` / `#868e96` |
| blue | `#228be626` / `#74C0FC` | `#228be61a` / `#228BE6` |
| green | `#40c05726` / `#8CE99A` | `#40c0571a` / `#40C057` |
| orange | `#fd7e1426` / `#ffc078` | `#fd7e141a` / `#fd7e14` |
| red | `#fa525226` / `#ffa8a8` | `#fa52521a` / `#fa5252` |
| indigo | `#4c6ef526` / `#91a7ff` | `#4c6ef51a` / `#4c6ef5` |

## Radius, spacing, type

| Token | Variable | Value |
| --- | --- | --- |
| Default radius (cards, buttons, checkbox, tooltip) | `--mantine-radius-default` | `0.25rem` = **4px** |
| sm / md / lg / xl radius | `--mantine-radius-sm/md/lg/xl` | 4px / 8px / 16px / 32px |
| Spacing xs / sm / md / lg | `--mantine-spacing-*` | 10px / 12px / 16px / 20px |
| Font family | `--mantine-font-family` | `-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif, Apple Color Emoji, Segoe UI Emoji` |
| Font size xs / sm / md | `--mantine-font-size-*` | 12px / 14px / 16px |
| Line height xs / sm / base | `--mantine-line-height-xs/sm`, `--mantine-line-height` | 1.4 / 1.45 / 1.55 |
| Shadow sm (Details accordion) | `--mantine-shadow-sm` | `0 1px 3px #0000000d, #0000000d 0 10px 15px -5px, #0000000a 0 7px 7px -5px` |
| Shadow md (our floating panel) | `--mantine-shadow-md` | `0 1px 3px #0000000d, #0000000d 0 20px 25px -5px, #0000000a 0 10px 10px -5px` |

Every sidebar element measured has a **4px** radius: cards, the Details
accordion, the action-icon buttons, the Download button and the "LORA" badge.
Nothing in the sidebar uses 8px except the 36px ThemeIcon next to a file.

## Components (sidebar)

**Sidebar column**: `padding: 16px`, cards stacked in a Mantine Stack with
`gap: 16px`; each card spans the full column width (339.33px at 1440px).

**Card** (Download card, action-button card): `background: default`,
`border: 1px solid gray-3/dark-4`, `border-radius: 4px`, `padding: 16px`,
no shadow.
- Header section: `margin: -16px -16px 0`, `padding: 10px 12px`,
  `border-bottom: 1px`, height 41.3px. Title `sm` 14px / 600 / 20.3px in text
  colour; right-hand note `xs` 12px / 400 / 16.8px dimmed.

**Details card** (Mantine Accordion item): `background: body (#1A1B1E)`,
`border: 1px #373A40`, `border-radius: 4px`, `shadow-sm`, `overflow: hidden`.
- Control: `padding: 12px 16px`, label 16px / 400, height 48.8px.
- Chevron: Mantine's 15x15 SVG (below), 16px, `color` = control colour
  (dark-0 `#C1C2C5` / black `#222`), opacity 1. Open: `data-rotate` gives
  `transform: rotate(180deg)` (points up); collapsed: no transform (points
  down). `transition: transform .2s ease`.
- Rows: `padding: 10px 16px`, `border-bottom: 1px`, height 41.3px incl.
  border, `gap: 16px`. Label 14px dimmed; value 14px text; links 14px anchor.

**Download button** (Mantine Button, `variant="light"`, block): height 36px,
`padding: 0 18px`, radius 4px, 14px / 600 / line-height 1, text
`--mantine-color-blue-light-color`. Background and border are inline literals
in **both** themes: `rgba(34,139,230,.15)` and `1px solid rgba(34,139,230,.3)`.
Because the inline background wins, there is **no hover change**; pressing
moves it down 1px (`.mantine-active:active { transform: translateY(1px) }`).
Icon: tabler `download`, 20px, stroke 2, gap 8px. Disabled (Mantine):
background dark-6 / gray-1, text dark-3 / gray-5, transparent border (the
panel deviates from this, see below).

**Action-icon buttons** (like / notify / share / collection): Civitai
`filledGray`, 36px high, radius 4px, background `--mantine-color-gray-filled`
(`#343a40`), icon 18px white; light theme `#fefefe` with a `#ced4da` border.

**Badge** (`data-civitai-ui="badge"`, e.g. "LORA" in Details): radius 4px
(the `badgeRadiusXl` class is overridden by the base rule), 1px transparent
border, 700 weight, uppercase, `letter-spacing: .25px`; size `sm` renders 26px
high at 13px; gray light colours above.

**Checkbox** (Mantine, size sm; none on the model page, values from Civitai's
loaded stylesheet): 20px, `border-radius: var(--mantine-radius-default)`,
1px border `dark-4` / `gray-4`, background `dark-6` / `white`; checked fills
with primary; tick is Mantine's CheckIcon; `transition: .1s`.

**Tooltip** (Mantine): radius 4px, 14px, `padding: 5px 10px`; dark theme
`gray-2` background with black text, light theme `gray-9` with white text.

**Focus ring**: `outline: 2px solid var(--mantine-primary-color-filled)`,
`outline-offset: 2px`.

## Icons

Civitai uses Tabler icons inline: 24x24 viewBox, `fill="none"`,
`stroke="currentColor"`, `stroke-width="2"`, round caps and joins, sized 12 to
20px, coloured by `currentColor`. Stat icons are drawn at `opacity: .5`.

| Icon | Used for | Paths |
| --- | --- | --- |
| `tabler-icon-download` | Download button (20px), download stat (16px) | `M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2 -2v-2` `M7 11l5 5l5 -5` `M12 4l0 12` |
| `tabler-icon-circle-check` | our "in library" row (16px) | `M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0` `M9 12l2 2l4 -4` |
| `tabler-icon-category` | file type ThemeIcon | `M4 4h6v6h-6z` `M14 4h6v6h-6z` `M4 14h6v6h-6z` `M17 17m-3 0a3 3 0 1 0 6 0a3 3 0 1 0 -6 0` |
| `tabler-icon-radar-2` | "Verified" line (12px) | see Tabler |
| `tabler-icon-bolt` | buzz stat | `M13 3l0 7l6 0l-8 11l0 -7l-6 0l8 -11` |
| others | thumb-up, bell-plus, share-3, bookmark, info-square-rounded, dots-vertical, brush | see Tabler |

Accordion chevron (Mantine, not Tabler), filled:

```html
<svg viewBox="0 0 15 15" fill="none"><path fill="currentColor" fill-rule="evenodd" clip-rule="evenodd"
  d="M3.13523 6.15803C3.3241 5.95657 3.64052 5.94637 3.84197 6.13523L7.5 9.56464L11.158 6.13523C11.3595 5.94637 11.6759 5.95657 11.8648 6.15803C12.0536 6.35949 12.0434 6.67591 11.842 6.86477L7.84197 10.6148C7.64964 10.7951 7.35036 10.7951 7.15803 10.6148L3.15803 6.86477C2.95657 6.67591 2.94637 6.35949 3.13523 6.15803Z"/></svg>
```

Mantine CheckIcon (checkbox tick), viewBox `0 0 10 7`:
`M4 4.586L1.707 2.293A1 1 0 1 0 .293 3.707l3 3a.997.997 0 0 0 1.414 0l5-5A1 1 0 1 0 8.293.293L4 4.586z`.

## How the LoRA Manager panel maps to this

| Panel part | Native model | Values |
| --- | --- | --- |
| Card | Download card | default surface, `light-dark(gray-3, dark-4)` border, 4px radius, no shadow inline; `shadow-md` when floating |
| Header | Card header section + accordion chevron | 10px 12px, 14px/600 title, 1px divider, chevron rotates 180deg when open |
| State pill | Badge (light variant) | 20px, 11px/700 uppercase, 4px radius, `<c>-light` / `<c>-light-color`: gray none, green in library, indigo downloaded before, orange queued/paused, blue downloading, red failed/offline |
| Toolbar | Anchors | xs 12px, anchor colour, underline on hover |
| Version rows | Details rows | 10px 16px, 1px dividers, 14px text, `default-hover` on hover |
| Checkbox | Mantine Checkbox sm | 20px, 4px radius, `default-border`, `default` background, primary when checked, Mantine tick |
| Row status | Tabler icons / status text colours | circle-check in `green-text`; download icon dimmed; percent in `blue-text`; queued/paused in `orange-text`; failed in `red-text` |
| Scroll area | Mantine ScrollArea thumb | `scrollbar-color: light-dark(gray-4, dark-3) transparent`, thin |
| Download button | Download button | identical values, tabler download icon, no hover change, 1px press |
| Messages | `xs` text | 12px / 1.4 dimmed; errors `--mantine-color-error` |

All values are written as `var(--mantine-*, <measured dark value>)`, so the
panel follows Civitai's theme and still renders sensibly where a variable is
missing.

Known deviations: the pill is 20px / 11px instead of the 26px / 13px `sm`
badge, to fit the header row; the disabled Download button does **not** use
Mantine's disabled colours (in dark mode those equal the card surface, so only
grey text and icon were left floating in the footer). It is a muted version of
the light button instead: same size and 4px radius, `1px solid
rgba(34,139,230,.2)` border, `rgba(34,139,230,.07)` fill, text and icon in
`--mantine-color-dimmed`, `cursor: not-allowed`, no press offset.

## Inspecting Civitai for future UI work

1. Open a public model page (no login) at desktop width (1440px or more puts
   the sidebar on the right).
2. Find the element by its text and walk up with `getComputedStyle`; read
   `className`, `data-*` attributes and the inline `style` (Civitai sets
   several colours inline, which beat its stylesheet).
3. Read variables from `getComputedStyle(document.documentElement)`.
4. For light values, set `data-mantine-color-scheme="light"` on `<html>`
   locally and read again; restore it afterwards.
5. Search `document.styleSheets` for a Mantine class (`m_xxxxxxxx`) to see
   state rules (hover, checked, disabled) that are not visible at rest.
6. Prefer the Mantine variable with the measured dark value as fallback; use
   `light-dark()` only where Mantine itself switches between two palette
   entries.
