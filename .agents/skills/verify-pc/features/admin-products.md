# Admin products list

## Sub-features

- `/admin` (admin only, name `Admin`): h1 "Products", then every product from `GET /products/all`, active and inactive, in the server's order.
- Row: name, description, price as USD (`Intl`, 1234.5 -> $1,234.50, 0 -> $0.00), chip ACTIVE (Young Leaf fill) or INACTIVE (outlined, muted).
- 1440: table in a rounded panel with NAME / DESCRIPTION / PRICE / STATUS. 768-1023: Description column hidden. Below 768: no header, one card per product.
- A 403 from the page's own call sends the user to `/` (Home, the shop). The route guard keeps a shopper (-> `/`) and a guest (-> `/login`) off `/admin`.
- Read-only. ADD PRODUCT, EDIT and the switch are ECA-14, ECA-16, ECA-17.

## How to get to it (user POV)

Sign in as the seed admin, click Dashboard in the nav (or open `/admin`).

## Driving it with verify-pc

`npm run verify -- flow admin-products --width 390,1440` (light then dark). It makes two active products and one archived product through the admin API (names `ECA-15 <letter> <hex>`), and archives them again when it ends.
`npm run verify -- api GET /products/all --expect 401`, `... --as shopper --expect 403`, `... --as admin --expect 200`.

## What proves it works

- `flow admin-products`: browser `GET /products/all` is 200 (preflight ignored); rows equal the API (same set, order, count); the three new products are listed; name, description, USD price and chip equal the API per row; Active/Inactive per product; 1440 header NAME / DESCRIPTION / PRICE / STATUS, rows `table-row`, panel in the surface colour; 390 no header, rows `block`, stacked, same width, chip inside the card; Active chip is `--tertiary` with `--on-fill` text, Inactive is `--border` line + `--text-muted` text with no fill; no controls in the list; Description gone at 800 and back at 1024; no sideways scroll; no console errors; seed shopper on `/admin` lands on `/`; admin page with a swapped-in shopper token gets 403 from the server and lands on `/`.
- Run result for ECA-15: 36 checks pass at 390 and at 1440.

## Gotchas

- `Network.responseReceived` also reports the CORS preflight (OPTIONS, status 200) for the same URL: skip `type: "Preflight"` when reading the status of the real call.
- The 403 check needs a client-side move: load `/admin` as admin, click Shop, swap `localStorage.token` for the shopper's, click Dashboard. A fresh page load would re-read `/users/details` and the guard would send the shopper away before the list call.
- The list is the whole `products` collection of the private DB, so row counts grow with other flows (catalog makes archived products too). Compare with the API, never with a fixed number.
- Test products stay in the private DB (archived).
