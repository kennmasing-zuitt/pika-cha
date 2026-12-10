> **Superseded 2026-12-10:** describes the old Amplified Hollow design. The current design is Ceremonial Mischief in the root `DESIGN.md`.

# Amplified Hollow

A dark-stage theme with one red light: giant hollow headings, whisper-quiet labels, and ticket-like data. Built from this repo's `DESIGN.md`, which stays the source of truth if the two ever differ.

## Color Palette

- **Ink**: `#141212` - Page and slide backgrounds (warm near-black, never pure #000)
- **Stage Red**: `#E21638` - The one accent: primary action, selected state, small chips, red-duotone hero image
- **Bone**: `#ECE6DC` - Main text and hollow-heading strokes
- **Ash**: `#968E86` - Labels, metadata, secondary text

Supporting values (use sparingly):

- **Signal**: `#FF3355` - Red for small text or thin lines on Ink (Stage Red is too dark there for AA)
- **Stage / Haze**: `#1C1918` / `#2A2423` - Raised surfaces and their hover
- **White**: `#FFFFFF` - Text on Stage Red, and the single brightest solid on a screen

## Typography

- **Headers**: Big Shoulders Display ExtraBold (800) - tall and tight; the largest heading is usually hollow (transparent fill, 1.5px Bone stroke); never below 2.5rem
- **Body Text**: Instrument Sans - short paragraphs only (max 60ch)
- **Labels / Buttons**: Jura Medium/Bold - uppercase, letter-spacing 0.24–0.32em
- **Data**: DM Mono - dates, times, seats, prices, order numbers (tabular numbers)

## Rules

- Square corners, no shadows, no gradients between hues. Depth comes from Ink → Stage → Haze and a faint film grain.
- One Stage Red action per screen or slide.
- Big jumps in size: a tiny label right above a huge hollow word, with nothing in between.
- Images are grayscale with grain; one hero image may be red duotone.

## Best Used For

Event and ticketing products, music and live-venue brands, launch pages, pitch decks and specs for this booking site.
