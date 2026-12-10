---
version: alpha
name: Ceremonial Mischief
brand: Pika Cha  # temporary shop name, pending partner decision
description: >-
  E-commerce design system for Pika Cha (temporary brand name), a shop selling high-grade matcha sourced from
  Uji and Kyoto. Woodblock-ink illustration, sakura-pink fields and rice-paper
  cream; a tea ceremony performed with a grin. Light mode is the default;
  dark mode lives in the Colors section and theme.css.
colors:
  primary: "#345C36"
  on-primary: "#F3EFE4"
  primary-deep: "#1E3522"
  secondary: "#E289B3"
  secondary-text: "#A3346A"
  tertiary: "#7DB53C"
  wash: "#F7D0E1"
  neutral: "#F3EFE4"
  surface: "#FBF9F4"
  text: "#1E3522"
  text-muted: "#56664F"
  border: "#D9D3C4"
  error: "#A8321E"
  on-error: "#FBF9F4"
typography:
  display:
    fontFamily: Anton
    fontSize: 7.5rem
    fontWeight: 400
    lineHeight: 0.9
    letterSpacing: "0.005em"
  h1:
    fontFamily: Anton
    fontSize: 4rem
    fontWeight: 400
    lineHeight: 0.95
    letterSpacing: "0.01em"
  h2:
    fontFamily: Anton
    fontSize: 2.5rem
    fontWeight: 400
    lineHeight: 1
    letterSpacing: "0.01em"
  h3:
    fontFamily: Anton
    fontSize: 1.5rem
    fontWeight: 400
    lineHeight: 1.1
    letterSpacing: "0.02em"
  body-lg:
    fontFamily: Noto Sans JP
    fontSize: 1.125rem
    fontWeight: 300
    lineHeight: 1.6
  body-md:
    fontFamily: Noto Sans JP
    fontSize: 1rem
    fontWeight: 400
    lineHeight: 1.6
  body-sm:
    fontFamily: Noto Sans JP
    fontSize: 0.875rem
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: Noto Sans JP
    fontSize: 0.75rem
    fontWeight: 500
    lineHeight: 1.2
    letterSpacing: "0.14em"
  price:
    fontFamily: Noto Sans JP
    fontSize: 1.25rem
    fontWeight: 500
    lineHeight: 1.2
    fontFeature: "'tnum' 1"
  kanji:
    fontFamily: Noto Serif JP
    fontSize: 2rem
    fontWeight: 900
    lineHeight: 1.15
rounded:
  sm: 8px
  md: 14px
  lg: 24px
  xl: 36px
  full: 999px
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 40px
  2xl: 64px
  3xl: 112px
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: 16px 28px
    height: 52px
  button-primary-hover:
    backgroundColor: "{colors.primary-deep}"
    textColor: "{colors.on-primary}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.primary}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: 16px 28px
    height: 52px
  button-secondary-hover:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.primary-deep}"
  page:
    backgroundColor: "{colors.neutral}"
    textColor: "{colors.text}"
    typography: "{typography.body-md}"
  hero-band:
    backgroundColor: "{colors.secondary}"
    textColor: "{colors.primary-deep}"
    typography: "{typography.display}"
    rounded: "{rounded.xl}"
    padding: 64px
  product-card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.lg}"
    padding: 20px
  product-card-image:
    backgroundColor: "{colors.wash}"
    rounded: "{rounded.md}"
  price-tag:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.primary-deep}"
    typography: "{typography.price}"
  grade-badge:
    backgroundColor: "{colors.tertiary}"
    textColor: "{colors.primary-deep}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: 6px 12px
  origin-highlight:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.primary-deep}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: 4px 8px
  origin-kanji:
    backgroundColor: "{colors.neutral}"
    textColor: "{colors.primary}"
    typography: "{typography.kanji}"
  sale-label:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.secondary-text}"
    typography: "{typography.label}"
  text-muted:
    backgroundColor: "{colors.neutral}"
    textColor: "{colors.text-muted}"
    typography: "{typography.body-sm}"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    typography: "{typography.body-md}"
    rounded: "{rounded.md}"
    padding: 14px 16px
    height: 52px
  divider:
    backgroundColor: "{colors.border}"
    textColor: "{colors.text}"
    height: 1px
  error-banner:
    backgroundColor: "{colors.error}"
    textColor: "{colors.on-error}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.md}"
    padding: 12px 16px
  cart-count:
    backgroundColor: "{colors.secondary}"
    textColor: "{colors.primary-deep}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    size: 22px
---

## Overview

Ceremonial Mischief is a ceremony performed with a grin. The shop, **Pika Cha**
(a temporary brand name, still to be confirmed), sells serious
tea (single-origin ceremonial and premium grades from Uji and the hills around
Kyoto) but never acts stiff about it. Discipline shows in the restraint: two
type families, one action colour, wide quiet fields. The playful side shows in
the illustration: brush-ink drawings with a thin cream rim, like paper
cut-outs, that lean, splash and drift across the layout.

The source canvas sets three rules that every screen keeps:

1. **One monumental thing per view.** A giant condensed heading or a large ink
   illustration, never both at full size in the same viewport.
2. **Repetition with variation.** Grades, steps and tin sizes appear as rows of
   equal items, each drawn slightly differently.
3. **Text is sparse.** Labels and short lines only. Long copy is limited to the
   product story and brew guide, in short blocks.

## Colors

Light mode is the default (front matter). Five tones come straight from the
canvas; the rest exist for function.

- **Primary, Forest Ink (#345C36):** the drawing colour. It fills the one
  primary action per view (Add to cart, Checkout), and is used for headings and
  illustration line work. 6.69:1 against cream.
- **Primary Deep (#1E3522):** body text, the hover state of primary, and text on
  every coloured fill (pink, wash, leaf). 11.51:1 against cream.
- **Secondary, Sakura (#E289B3):** brand surfaces only: the hero band,
  campaign panels, the cart count. Never a button. Forest Ink on Sakura is
  3.1:1, so it's allowed only for display type at 48px or more; all
  smaller text on Sakura uses Primary Deep (5.33:1).
- **Secondary Text (#A3346A):** sakura deepened for small text: sale labels,
  "limited harvest" notes. 5.61:1 against cream.
- **Tertiary, Young Leaf (#7DB53C):** grade badges and the freshness mark
  (harvest date). Always paired with Primary Deep text (5.38:1); never use
  Forest Ink on it (3.13:1).
- **Wash (#F7D0E1):** the canvas' pale highlight bar. Used behind origin text
  (`UJI · KYOTO`), product image wells and secondary-button hover.
- **Neutral, Rice Paper (#F3EFE4):** the page. **Surface (#FBF9F4):** cards,
  inputs, drawers.
- **Text Muted (#56664F):** metadata (weight, harvest month). 5.36:1.
- **Border (#D9D3C4):** hairlines and input outlines, drawn as fills.
- **Error (#A8321E):** off-palette vermilion, so an error is never confused
  with the green action or the pink brand surface. Always shown with an icon
  and words.

Success uses Young Leaf with a check icon and Primary Deep text, never pink.

### Dark mode

Same token names; the night version of a tea room. Lowest text pair: 6.25:1.

- `primary`: **#8CC04A** (Young Leaf lifted; the action fill in dark mode)
- `on-primary`: **#12201A** (7.82:1 on primary)
- `primary-deep`: **#A9D46E** (hover of primary)
- `secondary`: **#EE9CC3** (brand surfaces; text on it uses #12201A, 8.16:1)
- `secondary-text`: **#EE9CC3** (6.97:1 on surface)
- `tertiary`: **#8CC04A** (grade badges, text #12201A)
- `wash`: **#3B2431** (dark plum wash; cream text 12.33:1, pink text 6.87:1)
- `neutral`: **#12201A** (page)
- `surface`: **#1B2E22** (cards, inputs)
- `text`: **#F3EFE4** (14.65:1 on page, 12.51:1 on surface)
- `text-muted`: **#AEB8A6** (8.18:1 on page, 6.99:1 on surface)
- `border`: **#3E5A44**
- `error`: **#FF8A73**, `on-error`: **#12201A** (7.32:1 on page)

What changes: in dark mode, Forest Ink becomes the page family, so the
action colour moves to Young Leaf. Illustrations swap ink lines to cream
(#F3EFE4) with a dark rim (#12201A), keeping the paper-cut look in reverse.
Sakura stays as the brand surface in both modes. Code tokens live in
`theme.css` (`:root` = light, `[data-theme="dark"]` = dark, plus
`prefers-color-scheme`).

## Typography

- **Anton (headings):** very condensed, heavy, flat-cut stroke ends, no
  thick/thin contrast. Uppercase only. Set tight (`lineHeight` 0.9 to 1.1).
  `display` is reserved for the hero and campaign panels; it may be stretched
  up to `scaleY(1.15)` like the canvas heading, with a solid unstretched
  fallback.
- **Noto Sans JP (body):** wide, open, round, in Light (300) or Regular (400).
  It covers Latin and Japanese, so product names like 宇治 sit on the same
  baseline as English text. Use `label` (uppercase, tracked 0.14em) for nav,
  buttons, grades and origins.
- **Price:** Noto Sans JP 500 with tabular figures, so prices line up in grids
  and the cart.
- **Noto Serif JP Black (kanji accent):** one vertical kanji column per page at
  most (e.g. 宇治 on Uji products, 京都 on Kyoto ones, 一期一会 in the footer).
  Decorative, `aria-hidden` with a visible romanised label nearby.

Copy rule: short lines, no paragraphs over 3 sentences, never a wall of text.

## Layout

12-column grid, max width 1280px, 24px gutters, 4px spacing base. Wide
margins; space is the quiet field the drawings move across.

Key screens:

- **Home:** Sakura `hero-band` with a giant Anton word on the left and one ink
  illustration bursting toward the right (splash, drifting petals). Below it, a
  row of five brew steps (Powder, Stroke, Whisk, Foam, Pour) as five equal
  round studies, then featured products.
- **Shop (listing):** filter chips for grade (Ceremonial, Premium, Culinary),
  origin (Uji, Kyoto) and tin size; 4-up grid on desktop, 2-up on mobile.
  Cards are a rhythm of equal items, each with its own small illustration.
- **Product detail:** image well (Wash) left, info right: origin highlight,
  Anton product name, grade badge, harvest month and cultivar as muted
  metadata, tin size selector, price, one `button-primary`. Below that come
  tasting notes as three short lines, a brew guide using the five-step row,
  and the farm or region story with a vertical kanji column.
- **Cart and checkout:** single column, max 640px, surface panels. One
  primary action per step; no illustration.
- **Account and orders:** plain surface lists; order numbers and dates in
  `price` style (tabular figures).

Short rows of equal items (steps, grades, sizes) are centred; everything else
aligns to a hard left edge.

## Elevation & Depth

Flat, like printed paper. There are no blurred drop shadows. Depth comes from
the **paper-cut rim**: a 3px ring in the page colour, then a 2px ring in
Primary (`box-shadow: 0 0 0 3px var(--neutral), 0 0 0 5px var(--primary)`).
Use it for hover and selected cards, focus rings and the open cart drawer.
Overlays (drawer, modal) sit over a 40% Primary Deep scrim.

## Shapes

Generous rounded panels (`xl` 36px) for hero and campaign bands, like the
rounded panels in the source boards. Cards use `lg` 24px, image wells and
inputs `md` 14px, buttons and badges are fully round. Illustrations are
brush-line drawings with a cream rim, drawn flat with one fill tone; the only
texture is sparse hatching where an object meets the ground.

## Components

- `button-primary`: Forest Ink pill, cream uppercase label. One per view.
  Hover deepens to Primary Deep.
- `button-secondary`: surface pill with a 2px Primary outline; hover fills
  with Wash.
- `hero-band`: Sakura rounded panel, giant Anton word, one illustration.
- `product-card`: surface card, Wash image well, origin highlight, name (h3),
  grade badge, price. Hover and selected states use the paper-cut rim.
- `grade-badge`: Young Leaf pill: CEREMONIAL, PREMIUM, CULINARY.
- `origin-highlight`: Wash bar behind tracked origin text, as on the canvas
  footer ("UJI · KYOTO").
- `origin-kanji`: optional vertical kanji column, decorative.
- `price-tag`: tabular figures; a sale price adds `sale-label` in Secondary
  Text.
- `input`: surface field, Border outline, focus with the paper-cut rim.
- `cart-count`: small Sakura dot with Primary Deep figure.
- `error-banner`: vermilion with icon and short message.
- `divider`: 1px Border fill, `aria-hidden`.

## Do's and Don'ts

- Do keep one primary action per view and one monumental element per view.
- Do write headings in uppercase Anton, and keep body copy short in Noto Sans JP.
- Do put Primary Deep text on every coloured fill (Sakura, Wash, Leaf).
- Do draw illustrations as brush lines with a cream rim, and let them break
  out of their panel by a few pixels.
- Don't use Sakura for buttons or links; it's a surface, not an action.
- Don't put Forest Ink small text on Sakura or Young Leaf (fails contrast).
- Don't use gradients, glossy effects or blurred shadows.
- Don't use more than three palette colours in one component.
- Don't copy the canvas literally (no big bowl on every page). Pick one
  playful gesture per screen.
