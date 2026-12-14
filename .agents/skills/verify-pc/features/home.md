# Home

## Sub-features

- Layout: nav, one centred container (max 1920px), footer with the tagline.
- Hero band (approved line, bowl) and "Shop all": one card per active product (name, description, USD price, "View"), 2 columns at 390, 4 at 1440. Each card opens the Product page, see [catalog-product.md](catalog-product.md).
- FEATURED (ECA-35): above "Shop all", the 3 newest active products by `createdOn`, one column at 390 and three at 1440; the grid below still lists every product. Flows count cards inside `.cm-product-grid`. See [account.md](account.md).

## How to get to it (user POV)

Open http://localhost:5173/. No sign-in.

## Driving it with verify-pc

`npm run verify -- flow smoke --width 390,1440`, `flow catalog --width 390,1440`, `fit wide`, `text main`.

## What proves it works

- `flow smoke`: browser `GET /products/active` status 200; `.cm-product-name` texts equal the API's names.
- `fit wide`: `.container-max` boxes at most 1920px wide and centred at 1920 and 2560.

## Gotchas

- Fresh seed has no products; `up` adds two through the admin API (private DB only).
- CSS uppercases the hero: compare `textContent`, not `innerText`.
