---
version: alpha
name: Ceremonial Mischief
brand: Pika Cha # temporary shop name, pending partner decision
description: >-
    E-commerce design system for Pika Cha (temporary brand name), a shop selling high-grade matcha sourced from
    Uji and Kyoto. Woodblock-ink illustration, sakura-pink fields and rice-paper
    cream; a tea ceremony performed with a grin. Light and dark (Forest + leaf)
    are both MVP themes; dark values live in the Colors section and theme.css.
    Approved screens: docs/design/figma.md.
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
    on-fill: "#1E3522"
    band: "#1E3522"
    on-band: "#F3EFE4"
    hero-heading: "#345C36"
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
        textColor: "{colors.hero-heading}"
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
        textColor: "{colors.on-fill}"
        typography: "{typography.label}"
        rounded: "{rounded.full}"
        size: 22px
    footer:
        backgroundColor: "{colors.band}"
        textColor: "{colors.on-band}"
        typography: "{typography.body-sm}"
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
- **Hero heading (#345C36):** the giant hero word is Forest Ink in **both**
  themes (approved round 1). It's display type only, so 3.1:1 on Sakura is
  allowed. The hero tagline under it stays Primary Deep (`on-fill`).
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
- **On-fill (#1E3522):** text on Sakura, Wash and Leaf fills, in both themes.
- **Band (#1E3522) / On-band (#F3EFE4):** the footer. 11.51:1.

Success uses Young Leaf with a check icon and Primary Deep text, never pink.

### Dark mode — Forest + leaf (approved)

Same token names. The night version is **green, not black**: a forest page,
lighter forest cards, leaf-green image wells, and the Sakura hero kept as the
anchor that links both themes. Pick B of the round-1 comparison.

| Token                     | Dark value  | Check                       |
| ------------------------- | ----------- | --------------------------- |
| `neutral` (page)          | **#255B35** | text 6.96:1                 |
| `surface` (cards, inputs) | **#326E43** | text 5.30:1                 |
| `wash` (image wells)      | **#85B837** | on-fill 5.61:1              |
| `text`                    | **#F3EFE4** | see above                   |
| `text-muted`              | **#E0E8D8** | 6.36:1 page, 4.85:1 surface |
| `primary` (action fill)   | **#8CC04A** | on-primary 7.82:1           |
| `on-primary`              | **#12201A** |                             |
| `primary-deep` (hover)    | **#A9D46E** | on-primary 9.89:1           |
| `secondary` (Sakura)      | **#E289B3** | unchanged from light        |
| `secondary-text`          | **#FFD6E7** | 6.10:1 page, 4.65:1 surface |
| `tertiary`                | **#8CC04A** |                             |
| `border`                  | **#77A56A** | decorative hairline         |
| `error`                   | **#FFDCD3** | 6.26:1 page, 4.77:1 surface |
| `on-error`                | **#12201A** | 13.17:1 on error            |
| `on-fill`                 | **#1E3522** | Sakura 5.33:1, Leaf 5.61:1  |
| `band` (footer)           | **#1C472A** | on-band 9.21:1              |
| `on-band`                 | **#F3EFE4** |                             |
| `hero-heading`            | **#345C36** | same as light               |

Rules for dark mode:

- `primary` (#8CC04A) is a **fill**, not a text colour, on dark surfaces
  (2.83:1 on surface). Links and labels on forest use `text`.
- Illustrations keep their **light** colours (cream object, Forest Ink lines)
  and sit on Leaf wells. Don't invert them.
- The hero band, hero heading and hero illustration look the same in both
  themes.
- `secondary-text` and `error` are lighter than the Figma Night variables
  (#EE9CC3, #FF8A73), which fail AA as small text on forest. Use the values
  above in code; Figma is to be synced.

Code tokens live in `src/styles/theme.css` (`:root` = light,
`[data-theme="dark"]` = dark, plus `prefers-color-scheme`).

### Theme switch (MVP)

- One icon-only button at the far right of every nav: moon = switch to dark,
  sun = switch to light. 44×44px hit area, `aria-label` names the action.
- Set `data-theme` on `<html>`. Save an explicit choice in `localStorage`;
  with no saved choice, follow `prefers-color-scheme`.
- Apply the saved theme before first paint (inline script in `index.html`) so
  the page doesn't flash the wrong theme.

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

12-column grid, 24px gutters, 4px spacing base. Wide margins; space is the
quiet field the drawings move across. Design frames are 1440px (desktop) and
390px (mobile); tablet follows the mobile stack up to 991px.

**Wide screens (required, no Figma frames):** all content sits in one centred
container capped at **1920px** (`max-width: 1920px; margin-inline: auto`).
Nav and footer backgrounds may span the full viewport, but their content,
text, buttons and links stay inside the container. Keep the approved grid
counts; centre fixed-width multi-part blocks (cart, checkout, auth forms) as
one unit. Check at 2560px during development.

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
  primary action per step. The order-placed panel may show the swirl badge;
  there is no other illustration in cart or checkout.
- **Account and orders:** plain surface lists; order numbers and dates in
  `price` style (tabular figures).

Short rows of equal items (steps, grades, sizes) are centred; everything else
aligns to a hard left edge. Exceptions approved in round 1: Register and Log in
headings, the "Create an account." line and the switch line ("Already have an
account? LOG IN" / "New here? REGISTER") are centred; on the product page only
the product name is centred.

MVP screens are defined by the Figma file (S70–S74). The Home, filters, brew
guide and tasting notes above are Post-MVP direction.

### Copy (approved)

Keep text minimal: layout explains the action. Approved lines:

- Hero: **"Stone-ground, one bowl at a time."**
- Register lead: "Create an account."
- Guest on product page: "You need an account to add to cart."
- Empty cart: "Nothing in the bowl yet" + "Your cart is empty."
- Order placed: "Thank you. Your matcha is on its way."
- Footer only: "Matcha from Uji and Kyoto. Shipped worldwide."
- After Register, on Log in (ECA-31): **"Account created. Log in to continue."**
- Register button: "Create account"; under the form: "Already have an account? Log in".
- Catalog heading: "Shop all". Product page: "Back to shop" link; guest button "Log in".
  Product card: "View →". Admin, after a deactivate: "<name> is hidden from the shop. Turn it back on any time."
  (Approved by Kenneth 2026-12-11.)
- Cart and product page, supply (ECA-30; approved by Kenneth 2026-12-13): **"Couldn't load this item"** (a cart row
  whose product request failed), tags **"Out of stock"**, **"Discontinued"**, **"Not for sale right now"** (inactive
  product, by the server's reason; none = "Not for sale right now"), **"Remove unavailable items to check out."**
  (above a held CHECK OUT), **"Limited supply: max 5"** (at the cap of 5 per product).
  While a cart row cannot load, ORDER SUMMARY Items and TOTAL show **"—"** (no amount; ECA-30R2, Kenneth F2 B).

- Mobile nav (ECA-33), accessible names only (no visible text): **"Open menu"** (the bar's menu button),
  **"Close menu"** (the same button inside the open drawer). The cart icon link beside the menu button is
  named with the existing word "Cart".

- Admin dashboard (ECA-34; the strings in the agreed Figma frames, approved by Kenneth 2026-12-14):
  navbar item **"Dashboard ▾"** with the views **"Products"**, **"Orders"**, **"Users"** (headings PRODUCTS /
  ORDERS / USERS; no in-page tabs). Orders: per order the date ("14 Dec 2026"), `<name> × <n>` lines and **"Total"**.
  Users: chip **"Admin"**, label **"Shopper"**, button **"Make admin"**. Turn off: title `Turn off <name>?`,
  reasons **"Out of stock"** / **"Discontinued"**, buttons **"Cancel"** / **"Turn off"**. Make admin: title
  `Make <name> an admin?`, line `<email> gets full access to the dashboard. This can't be undone here.`, buttons
  **"Cancel"** / **"Make admin"**. Price error: **"Price must be more than 0."** (also for a negative price typed
  in the form); a non-number gets **"Price must be a number."**. A hidden "Reason" label names the turn-off radios.
  TODO(ECA-34): Kenneth confirms "No orders yet.", "No users yet." (empty lists) and "Unknown user" (an order
  whose user no longer exists).

- Account pages (ECA-35; the strings in the agreed Figma frames, approved by Kenneth 2026-12-14): navbar links
  **"Orders"** (shoppers) and **"Profile"** (shoppers and admins), also in the mobile drawer. Profile: heading
  PROFILE, read-only labels **"Name"**, **"Email"**, **"Mobile number"**; card heading **"Change password"**, labels
  **"Current password"**, **"New password"**, **"Confirm new password"**, button **"Save password"**. Errors:
  **"Current password is wrong."** (the server's 401), **"Use 8 or more characters."**, **"Passwords don't
  match."**, **"Enter your current password."** (current field empty). Order history: heading ORDER HISTORY,
  date ("14 Dec 2026"), `<name> × <n>` lines and **"Total"**; empty card **"No orders yet."** + button
  **"Keep shopping"**. Home: heading **"Featured"** above **"Shop all"**.
  TODO(ECA-35): Kenneth confirms the success line **"Password changed."** (not drawn).

Don't add counts ("6 matcha", "7 products · 6 active"), repeated taglines or
helper text beyond these. Field labels and error messages are always allowed.

## Elevation & Depth

Flat, like printed paper. There are no blurred drop shadows. Depth comes from
the **paper-cut rim**: a 3px ring in the page colour, then a 2px ring in
Primary (`box-shadow: 0 0 0 3px var(--neutral), 0 0 0 5px var(--primary)`).
Use it for hover and selected cards, focus rings and the open cart drawer.
The Order placed heading takes focus from script but is not a control: it
shows no rim.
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
- `product-card`: surface card, Wash image well, name (h3), description,
  price. MVP shows the same drawn tin in every image well (the API has no
  image field); origin highlight and grade badge are Post-MVP. Hover and
  selected states use the paper-cut rim.
- `grade-badge`: Young Leaf pill: CEREMONIAL, PREMIUM, CULINARY. **Post-MVP**
  (the API has no grade field). In the MVP, Young Leaf marks the Active status
  chip and success banners.
- `origin-highlight`: Wash bar behind tracked origin text, as on the canvas
  footer ("UJI · KYOTO"). **Post-MVP** (the API has no origin field).
- `origin-kanji`: optional vertical kanji column, decorative.
- `price-tag`: tabular figures; a sale price adds `sale-label` in Secondary
  Text.
- `input`: surface field, Border outline, focus with the paper-cut rim.
- `cart-count`: small Sakura dot with Primary Deep figure.
- `button-outline` (View cart): 2px Primary outline, no fill. Desktop: it
  shares the row with Add to cart at 8:4. Mobile: full width under Add to
  cart.
- `theme-toggle`: see Theme switch.
- `footer`: Band fill, On-band text, the only place the tagline appears.
- `error-banner`: vermilion with icon and short message.
- `status-tag`: small outlined pill, Text on Surface, uppercase tracked label (same shape as the
  Active chip). Says why a product can't be bought: Out of stock, Discontinued, Not for sale right
  now. Shown on the cart row and instead of Add to cart on the product page.
  TODO(ECA-30): Kenneth confirms the look (Figma has no tag frame).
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
