> **Superseded 2026-12-10:** describes the old Amplified Hollow design. The current design is Ceremonial Mischief in the root `DESIGN.md`.

# Figma file: Amplified Hollow — Event Booking

**Link:** https://www.figma.com/design/Slqy7eXUPG4SayBfH5s7z7

Built from [`DESIGN.md`](../../DESIGN.md), which stays the source of truth. If the file and `DESIGN.md` disagree, `DESIGN.md` wins and the file gets updated.

## Pages

- **Cover:** title card in the canvas style.
- **Foundations:** colour swatches, type specimens, spacing scale and the core rules.
- **Components:** Button, Text Button, Chip, Tempo Marks, Stat Block, Section Label, Input, Checkbox, Event Row, Waveform, Stage Light, Light Study, Grain, Brand, Nav Bar, Footer, Auth Tabs.
- **Screens:**
    - Landing: desktop 1440, mobile 390
    - Sign in / Register: Sign in, Register and Sign in with an error state on desktop 1440; Sign in and Register on mobile 390
    - Not Found: desktop 1440, mobile 390

## Tokens

- **Variables:** one collection, `Amplified Hollow`, with a single mode (`Dark`):
    - `color/*`: 12 colours
    - `spacing/*`: 10 sizes
    - `radius/*`: 2 sizes
- **Code names:** each variable's WEB code syntax is the matching CSS variable in [`tokens/theme.css`](tokens/theme.css), e.g. `var(--color-primary)`.
- **Text styles:** 11, named after the `DESIGN.md` typography tokens (`display-xl` … `button`).
- **Audit:** every solid fill and stroke on the Cover, Foundations, Components and Screens pages is bound to a variable. There are no drop shadows and no rounded corners.

## Known exceptions

- **Gradients:** Stage Light and Light Study use fixed gradient stops, because gradient stops cannot be bound to variables. The stops are `color/primary`, `#B8102E` and `color/ember`, or `color/bone` to near-ink.
- **Grain:** the overlay's noise layer uses an unbound 1% white fill. A paint bound to a variable ignores paint opacity and would wash the screen white.
- **Placeholders:** the event names, prices and images (abstract light studies) are made up.
