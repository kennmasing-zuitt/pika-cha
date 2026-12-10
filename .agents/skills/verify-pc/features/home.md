# Home

## Sub-features

- Layout: nav, one centred container (max 1920px), footer with the tagline.
- Hero line and the names of the active products from the server.

## How to get to it (user POV)

Open http://localhost:5173/. No sign-in.

## Driving it with verify-pc

`npm run verify -- flow smoke --width 390,1440`, `fit wide`, `text main`.

## What proves it works

- `flow smoke`: browser `GET /products/active` status 200; `main li` texts equal the API's names.
- `fit wide`: `.container-max` boxes at most 1920px wide and centred at 1920 and 2560.

## Gotchas

- Fresh seed has no products; `up` adds two through the admin API (private DB only).
- CSS uppercases the hero: compare `textContent`, not `innerText`.
