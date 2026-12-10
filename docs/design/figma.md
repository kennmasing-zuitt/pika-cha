# Figma — Ceremonial Mischief (Pika Cha)

**File:** [Ceremonial Mischief — E-Commerce App](https://www.figma.com/design/pnIM26lnJ4CfjtXJxodUYb)
**Status:** approved (light and dark, round 1, 2026-12-10).
**Scope:** MVP = Trello deliverables S70–S74 only. Everything else is Post-MVP.

The Figma file is the source of truth for screens. `DESIGN.md` is the source
of truth for tokens and rules. If they disagree, raise it; don't guess.

## Pages

| Page                                                                                | Use                                                                                                                                                                  |
| ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [01 Source Canvas](https://www.figma.com/design/pnIM26lnJ4CfjtXJxodUYb?node-id=0-1) | Poster the system is drawn from. Reference only.                                                                                                                     |
| 02 Wireframes                                                                       | Empty on purpose.                                                                                                                                                    |
| [03 Cover](https://www.figma.com/design/pnIM26lnJ4CfjtXJxodUYb?node-id=12-13)       | File cover. Not a screen.                                                                                                                                            |
| [04 Components](https://www.figma.com/design/pnIM26lnJ4CfjtXJxodUYb?node-id=1-4)    | Components, variables (modes **Paper** = light, **Night** = dark), [Night component reference](https://www.figma.com/design/pnIM26lnJ4CfjtXJxodUYb?node-id=23-2609). |
| [05 Prototypes](https://www.figma.com/design/pnIM26lnJ4CfjtXJxodUYb?node-id=1-5)    | MVP screens, desktop 1440 + mobile 390.                                                                                                                              |

## Screens → Trello

| Section                     | Trello                          | Link                                                                        |
| --------------------------- | ------------------------------- | --------------------------------------------------------------------------- |
| 01 · Register               | S70-02                          | [open](https://www.figma.com/design/pnIM26lnJ4CfjtXJxodUYb?node-id=20-2453) |
| 02 · Log in                 | S70-03                          | [open](https://www.figma.com/design/pnIM26lnJ4CfjtXJxodUYb?node-id=20-2727) |
| 03 · Catalog + product      | S70-04, S72-01                  | [open](https://www.figma.com/design/pnIM26lnJ4CfjtXJxodUYb?node-id=20-3013) |
| 04 · Admin dashboard        | S71-01 … S71-04                 | [open](https://www.figma.com/design/pnIM26lnJ4CfjtXJxodUYb?node-id=20-3445) |
| 05 · Cart                   | S72-02, S72-03, S73-01 … S73-04 | [open](https://www.figma.com/design/pnIM26lnJ4CfjtXJxodUYb?node-id=20-4772) |
| 06 · Checkout               | S74-01                          | [open](https://www.figma.com/design/pnIM26lnJ4CfjtXJxodUYb?node-id=20-5307) |
| 07 · Night theme sample     | theme switch (all screens)      | [open](https://www.figma.com/design/pnIM26lnJ4CfjtXJxodUYb?node-id=23-2436) |
| 08 · Green theme comparison | —                               | Superseded; B selected. Don't build from it.                                |

Prototype flows (Present mode): Shopper, New user and Admin, each desktop and
mobile.

## What the prototype does not show

- **Dark mode on every screen.** Only Catalog (desktop + mobile) and the Night
  component reference are drawn dark. Build every screen from the shared
  tokens; dark then works everywhere.
- **Theme switch wiring.** Only the Catalog light ↔ dark pair is linked. On
  other screens the switch is drawn, not linked.
- **Wide screens.** No frames above 1440. The 1920px container rule in
  `DESIGN.md` → Layout is still required. Check at 2560px.
- **Tablet.** No frames. Follow the mobile stack up to 991px.
- **Real data.** Product names, prices (USD) and descriptions are placeholders.
  Every product uses the same drawn tin (the API has no image field).
- **Backend behaviour.** See `AGENTS.md` → Backend contract.

## Screenshots

`docs/design/screens/` holds approved exports for quick reference (light
Register, Log in, Catalog, Product, Admin edit, Cart, Order placed; dark
Catalog). Figma wins if they differ.

## Source

`docs/design/source-canvas/` holds the poster, its philosophy and the Pillow
scripts that drew the poster and the product illustrations.
`docs/design/assets/illustrations/` holds the exported illustrations.
