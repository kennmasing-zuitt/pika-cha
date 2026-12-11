# Admin products list

## Sub-features

- `/admin` (admin only, name `Admin`): h1 "Products", then every product from `GET /products/all`, active and inactive, in the server's order.
- Row: name, description, price as USD (`Intl`, 1234.5 -> $1,234.50, 0 -> $0.00), chip ACTIVE (Young Leaf fill) or INACTIVE (outlined, muted).
- 1440: table in a rounded panel with NAME / DESCRIPTION / PRICE / STATUS. 768-1023: Description column hidden. Below 768: no header, one card per product.
- A 403 from the page's own call sends the user to `/` (Home, the shop). The route guard keeps a shopper (-> `/`) and a guest (-> `/login`) off `/admin`.
- ADD PRODUCT (header row, the one primary action) opens the shared pop-up form: NAME, DESCRIPTION, PRICE (USD), CANCEL + ADD PRODUCT. Client rule: name and description not blank, price a plain number of 0 or more (0 allowed). `POST /products` is sent with the price as a JSON number; on 201 the form closes, the green banner `<name> saved.` shows above the table and the list is fetched again; on 400 the server's `error` text shows under the fields and the form stays open; a 403 sends the user to `/`.
- Esc, the x and CANCEL close the form; focus goes to NAME on open and back to ADD PRODUCT on close; the page behind is `inert` and does not scroll.
- EDIT and the switch are ECA-16 and ECA-17 (not built).

## How to get to it (user POV)

Sign in as the seed admin, click Dashboard in the nav (or open `/admin`), click ADD PRODUCT.

## Driving it with verify-pc

`npm run verify -- flow admin-products --width 390,1440` (light then dark). It makes two active products and one archived product through the admin API (names `ECA-15 <letter> <hex>`), and archives them again when it ends.
`npm run verify -- api POST /products '{"name":"n","description":"d","price":0}' --as admin --expect 201` (archive it after: `api PATCH /products/<id>/archive`).
`npm run verify -- api GET /products/all --expect 401`, `... --as shopper --expect 403`, `... --as admin --expect 200`.

## What proves it works

- `flow admin-products`: browser `GET /products/all` is 200 (preflight ignored); rows equal the API (same set, order, count); the three new products are listed; name, description, USD price and chip equal the API per row; Active/Inactive per product; 1440 header NAME / DESCRIPTION / PRICE / STATUS, rows `table-row`, panel in the surface colour; 390 no header, rows `block`, stacked, same width, chip inside the card; Active chip is `--tertiary` with `--on-fill` text, Inactive is `--border` line + `--text-muted` text with no fill; no controls in the list; Description gone at 800 and back at 1024; no sideways scroll; no console errors; seed shopper on `/admin` lands on `/`; admin page with a swapped-in shopper token gets 403 from the server and lands on `/`.
- Same flow, ECA-14 steps (light and dark): header row (ADD PRODUCT right at 1440, full width under the heading at 390); dialog roles and labels; focus in, page inert, scrim is `--primary-deep` at 40%; modal 560px centred at 1440, 12px inset at 390; buttons at least 44x44; an empty name, an empty description and price -1 each show their error, `aria-invalid`, and the Network log has no `POST /products`; Esc, x and CANCEL close with focus back; a valid product is one POST whose body price is a number, 201, banner above the table in `--tertiary`, the list fetched once more, the row equals the API; price 0 saves and shows $0.00; API 400 texts for blank name, blank description, price -1 and price `"5"`, 401 without a token, 403 for the shopper.
- Run result for ECA-15: 36 checks pass at 390 and at 1440. With ECA-14: 95 checks pass at 390 and at 1440.

## Gotchas

- A script `.click()` does not focus the button; the flow calls `focus()` first so "focus returns to the opener" is tested like a real click.
- Chrome may report the scrim's `color-mix()` as `color(srgb ...)`; the flow converts it before comparing.
- `watchNetwork` also records `requests` (method, url, postData): use it to count requests that must not happen.

- `Network.responseReceived` also reports the CORS preflight (OPTIONS, status 200) for the same URL: skip `type: "Preflight"` when reading the status of the real call.
- The 403 check needs a client-side move: load `/admin` as admin, click Shop, swap `localStorage.token` for the shopper's, click Dashboard. A fresh page load would re-read `/users/details` and the guard would send the shopper away before the list call.
- The list is the whole `products` collection of the private DB, so row counts grow with other flows (catalog makes archived products too). Compare with the API, never with a fixed number.
- Test products stay in the private DB (archived).
