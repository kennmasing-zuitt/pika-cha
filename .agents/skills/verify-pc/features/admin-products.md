# Admin products list

## Sub-features

- `/dashboard` (admin only, name `Dashboard`; `/admin` redirects to it, ECA-34): h1 "Products", then every product from `GET /products/all`, active and inactive, in the server's order.
- Row: name, description, price as USD (`Intl`, 1234.5 -> $1,234.50, 0.5 -> $0.50), chip ACTIVE (Young Leaf fill) or INACTIVE (outlined, muted).
- 1440: table in a rounded panel with NAME / DESCRIPTION / PRICE / STATUS. 768-1023: Description column hidden. Below 768: no header, one card per product.
- A 403 from the page's own call sends the user to `/` (Home, the shop). The route guard keeps a shopper (-> `/`) and a guest (-> `/login`) off `/admin`.
- ADD PRODUCT (header row, the one primary action) opens the shared pop-up form: NAME, DESCRIPTION, PRICE (USD), CANCEL + ADD PRODUCT. Client rule (ECA-34): name and description not blank, price a plain number above 0; 0 or less shows `Price must be more than 0.`, a non-number `Price must be a number.`, and nothing is sent. The server refuses 0 too (400 `Price must be more than 0.`). `POST /products` is sent with the price as a JSON number; on 201 the form closes, the green banner `<name> saved.` shows above the table and the list is fetched again; on 400 the server's `error` text shows under the fields and the form stays open; a 403 sends the user to `/`.
- Esc, the x and CANCEL close the form; focus goes to NAME on open and back to ADD PRODUCT on close; the page behind is `inert` and does not scroll.
- Actions column (ECA-17): EDIT, then a switch (`<button type="button" role="switch">`, `aria-checked`, accessible name `Deactivate <name>` on active rows and `Activate <name>` on inactive rows, 48x28 track in a 48x44 hit area; on = `--primary` track, off = `--border` track, knob `--surface`, focus rim `--rim`). Click: active row -> the Turn off dialog (ECA-34, see [dashboard.md](dashboard.md)); its TURN OFF sends `PATCH /products/<id>/archive` with `{ reason }`. Inactive row -> `PATCH /products/<id>/activate` at once. On 200 the chip and the switch follow in place (the 200 body has no product, so the row takes the state of the request that succeeded; no reload, no second `GET /products/all`). After a deactivate the green banner `<name> is hidden from the shop. Turn it back on any time.` shows (Figma text, `TODO(ECA-17): Kenneth confirms`); an activate shows no banner. An error shows `message ?? error` in the red line under the title and leaves the row alone; a 403 sends the user to `/`. One request at a time per row (`aria-disabled` while it runs).
- At 1440 the switch is in the ACTIONS column right of EDIT; at 390 it is on the price line, right of EDIT, inside the card.

## How to get to it (user POV)

Sign in as the seed admin, open the DASHBOARD menu in the nav and pick Products (or open `/dashboard`; `/admin` redirects), click ADD PRODUCT.

## Driving it with verify-pc

`npm run verify -- flow admin-products --width 390,1440` (light then dark). It makes two active products and one archived product through the admin API (names `ECA-15 <letter> <hex>`), and archives them again when it ends.
`npm run verify -- api POST /products '{"name":"n","description":"d","price":0}' --as admin --expect 400` (ECA-34S: price 0 is refused; use `"price":5 --expect 201` to make one and archive it after: `api PATCH /products/<id>/archive`).
`npm run verify -- api PATCH /products/<id>/archive --as admin --expect 200` (and `/activate`); `api GET /products/active --expect 200` for the catalog side.
`npm run verify -- api GET /products/all --expect 401`, `... --as shopper --expect 403`, `... --as admin --expect 200`.

## What proves it works

- `flow admin-products`: browser `GET /products/all` is 200 (preflight ignored); rows equal the API (same set, order, count); the three new products are listed; name, description, USD price and chip equal the API per row; Active/Inactive per product; 1440 header NAME / DESCRIPTION / PRICE / STATUS, rows `table-row`, panel in the surface colour; 390 no header, rows `block`, stacked, same width, chip inside the card; Active chip is `--tertiary` with `--on-fill` text, Inactive is `--border` line + `--text-muted` text with no fill; no controls in the list; Description gone at 800 and back at 1024; no sideways scroll; no console errors; seed shopper on `/admin` lands on `/`; admin page with a swapped-in shopper token gets 403 from the server and lands on `/`.
- Same flow, ECA-14 steps (light and dark): header row (ADD PRODUCT right at 1440, full width under the heading at 390); dialog roles and labels; focus in, page inert, scrim is `--primary-deep` at 40%; modal 560px centred at 1440, 12px inset at 390; buttons at least 44x44; an empty name, an empty description and price -1 each show their error, `aria-invalid`, and the Network log has no `POST /products`; Esc, x and CANCEL close with focus back; a valid product is one POST whose body price is a number, 201, banner above the table in `--tertiary`, the list fetched once more, the row equals the API; price 0 is refused in the form with no POST (ECA-34; the API answers 400 `Price must be more than 0.`); API 400 texts for blank name, blank description, price -1 and price `"5"`, 401 without a token, 403 for the shopper.
- Same flow, ECA-17 steps (light and dark, 390 and 1440): the row switch is a `button[type=button][role=switch]` with `aria-checked=true` and `Deactivate <name>`, 44x44 or more, track 48x28, on = `--primary`, off = `--border`, knob `--surface` at the right/left end; right of EDIT in the ACTIONS column at 1440, on the price line inside the card at 390; Tab from EDIT lands on it with `:focus-visible` and a `--primary` rim; a click is one browser `PATCH .../archive` = 200, chip INACTIVE, `aria-checked=false`, name `Activate <name>`, same document, `GET /products/all` not called again, the hidden banner shows; the API says `isActive:false`, `GET /products/active` (admin token and no token) lacks the id and `/` lacks the name; after a reload the row is still Inactive; a click is one `PATCH .../activate` = 200, chip ACTIVE, no banner, and the API, `GET /products/active` (same name, description, price) and `/` have it again; Space deactivates and Enter activates the focused switch; a shopper token swapped in makes the click answer 403, lands on `/` and the product is unchanged; API: archive/activate 200 first and repeated (`already archived` / `already active`, no `success`), 404 `{ error }` on archive and `{ message }` on activate, 401, 403, and a malformed id is a 500 (these two routes do not validate the id).
- Run result for ECA-15: 36 checks pass at 390 and at 1440. With ECA-14: 95 checks pass at 390 and at 1440. With ECA-34 (price 0 refused, switch through the dialog): 205 checks pass at 390 and at 1440.

## Gotchas

- A script `.click()` does not focus the button; the flow calls `focus()` first so "focus returns to the opener" is tested like a real click.
- Chrome may report the scrim's `color-mix()` as `color(srgb ...)`; the flow converts it before comparing.
- `watchNetwork` also records `requests` (method, url, postData): use it to count requests that must not happen.

- `Network.responseReceived` also reports the CORS preflight (OPTIONS, status 200) for the same URL: skip `type: "Preflight"` when reading the status of the real call.
- The 403 check needs a client-side move: load `/dashboard` as admin, click Shop, swap `localStorage.token` for the shopper's, pick Products in the DASHBOARD menu (the flow clicks the `.cm-dash-link`). A fresh page load would re-read `/users/details` and the guard would send the shopper away before the list call.
- The list is the whole `products` collection of the private DB, so row counts grow with other flows (catalog makes archived products too). Compare with the API, never with a fixed number.
- Test products stay in the private DB (archived).
- The switch has no text: the flow's controls check reads it by `role=switch`, not by `textContent`.
- Keyboard proof uses real CDP `Input.dispatchKeyEvent` (Tab, Space, Enter); a script `.click()` does not prove the keys work and does not set `:focus-visible`.
- Wait ~450 ms after the chip changes before reading switch colours (0.15 s transition).
- A malformed id on archive/activate is a server 500 with a Mongoose cast message, not a 400 (frozen server; the page never sends one).
