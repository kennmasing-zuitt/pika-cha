# Theme switch and page width

## Sub-features

- Toggle: icon button (moon in light, sun in dark) at the far right of the nav on every route from 768px (inside the right drawer below that, under the links), 44x44, `aria-label` "Switch to dark theme" / "Switch to light theme".
- Choice saved in `localStorage.theme` (only after a click); with nothing saved the device setting decides and later device changes are followed.
- Inline script in `index.html` `<head>` sets `<html data-theme>` before first paint; `src/lib/theme.js` owns the rest.
- Page width: nav, main and footer content sit in `.container-max` (max 1920px, centred); nav and footer backgrounds span the viewport.

## How to get to it (user POV)

Open any page, click the round button at the right end of the nav (on a phone: open the menu first). Reload: the theme stays.

## Driving it with verify-pc

`npm run verify -- flow theme --width 390,1440`, `fit wide --width 1920,2560`, `shot / --width 2560 --name wide`.

## What proves it works

- `flow theme`: one toggle on `/` and `/nope`, rightmost nav item (at 390: the last item of the open drawer, under the links), at least 44x44, label names the action; click sets `data-theme` and `localStorage.theme`, survives a reload on both routes; with nothing saved a dark or light device gives that theme (CDP `Emulation.setEmulatedMedia`); with a saved value that disagrees with the device, `data-theme` is set while `<head>` is parsing (no `<body>` yet), only ever holds the saved value, and is right at first paint; dark computed colours: body and nav `#255b35`, hero `#e289b3` with text `#1e3522`, footer `#1c472a`.
- `fit wide`: three `.container-max` boxes (nav, main, footer) exactly min(viewport, 1920) wide and centred (320px each side at 2560); nav and footer backgrounds full viewport width; main inside its container; no sideways scroll.

## Gotchas

- The loading check proves the inline script by looking for "no `<body>` yet" at the first `data-theme` write. Removing the script makes it fail (control run: `verify/control-no-inline-script.json` in the ticket folder). The first-paint check alone passes without the script on a fast local server.
- `initTheme()` writes the same value again after the inline script; that is not a change, the check allows it.
- Emulated `prefers-color-scheme` lasts only while the flow's DevTools connection is open; the flow resets it.
- Unit tests stub `matchMedia` with `src/mocks/matchMedia.js` (jsdom has none).
