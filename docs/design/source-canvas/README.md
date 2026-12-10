# Source canvas — Ceremonial Mischief

Reference only. Nothing here ships in the app.

- `ceremonial-mischief.jpg` / `.pdf` — the poster the design system comes from.
- `ceremonial-mischief.philosophy.md` — the visual philosophy behind it.
- `render.py` — draws the poster. `render_notext.py` / `render_notext_dark.py`
  — the hero bowl without text. `tin.py` / `tin_dark.py` — the product tin.
  The approved dark theme keeps the **light** illustrations on leaf-green
  wells (see `DESIGN.md` → Dark mode); the `_dark` scripts are kept as history.

Run with Python 3 + Pillow (+ NumPy). Fonts are not committed: download
Anton, Noto Sans JP and Noto Serif JP (Google Fonts, OFL) and save them beside
the scripts as `Anton.ttf`, `NotoSansJP.ttf` and `NotoSerifJP.ttf`. Output
files are written beside the scripts.
Exports used in Figma are in `../assets/illustrations/`.
