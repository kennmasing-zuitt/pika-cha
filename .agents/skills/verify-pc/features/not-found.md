# 404 page

## Sub-features

- Any unknown path renders `ErrorPage` inside the app layout: nav, one centred container, `main`, footer.

## How to get to it (user POV)

Open any path that is not a route, for example http://localhost:5173/nope. No sign-in.

## Driving it with verify-pc

`npm run verify -- flow notfound --width 390,1440`, `text main`.

## What proves it works

- `flow notfound`: path stays `/nope`; `main h1` is `404`; `nav.cm-nav` and the footer tagline are present; the h1 is not flush with the left edge; no horizontal scroll; no console errors.

## Gotchas

- `vite preview` serves `index.html` for unknown paths, so the router (not the server) renders the 404.
- The copy on this page predates DESIGN.md's approved list (pre-existing).
