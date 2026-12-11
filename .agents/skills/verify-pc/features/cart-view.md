# Cart page

## Sub-features

- Route `/cart` (name `Cart`, `meta.role` shopper). A guest goes to `/login`, the seed admin to `/admin`.
- Heading YOUR CART and KEEP SHOPPING (link to `/`) above the items; one row per cart line: tin (`TinImage`, product name), NAME, `$x.xx each`, quantity (read-only), the server's subtotal.
- ORDER SUMMARY card with Items = total quantity. Summary right of the items from 1024px (380px wide), under them below.
- Names and prices come from `GET /products/:id`, one call per product. A failed call shows `Unavailable` (no price line); quantity and subtotal stay.
- No cart (`GET /cart/get-cart` 404) or an empty list: the card `Nothing in the bowl yet` / `Your cart is empty.` / KEEP SHOPPING, no summary, no alert. Any other get-cart failure shows the server message.
- Left to later cards: stepper (ECA-20), TOTAL (ECA-22), REMOVE (ECA-23), CLEAR CART (ECA-24), CHECK OUT (ECA-25).

## How to get to it (user POV)

Sign in as a shopper, click Cart in the nav (or VIEW CART after adding a tin).

## Driving it with verify-pc

`npm run verify -- flow cart --width 390,800,1440` (each width runs light, then dark). It registers a fresh shopper per theme, opens `/cart` before the first add (empty state), then adds product A x3, product B x1 and a line with an unknown product id x4 through the API and opens `/cart` again.
`npm run verify -- text main` after `go /cart` shows the page text.

## What proves it works

- `flow cart` (390, 800, 1440; 80 checks each, all ok): `GET /cart/get-cart` is 404 for the new shopper in the API and in the browser; the empty card lines are exactly the two approved ones plus KEEP SHOPPING, no summary, no alert; with 3 lines every row's name, `$x.xx each`, quantity and subtotal equal `GET /cart/get-cart` + `GET /products/:id`; the unknown product's row reads `Unavailable`; one `GET /products/:id` per product in the browser; Items = 8; summary right of the items at 1440 (list 868px, summary 380px), under them at 390 and 800; hit areas 44px+; tin images load; title and card colours equal theme.css in both themes; no sideways scroll.
- Redirects: admin typing `/cart` lands on `/admin` with 0 `/cart/*` requests and the API answers 403; guest lands on `/login`.
- Unit: `src/mods/cart/CartPage.test.js`, `src/mods/cart/cart.store.test.js`, `src/router/index.test.js`.

## Gotchas

- CSS uppercases headings and the link: compare `textContent`, not `innerText`.
- The flow's `Unavailable` line uses an id the server accepts in add-to-cart (201) but `GET /products/:id` answers 404.
- Preflight `OPTIONS` answers show up in the network log: ignore `type: "Preflight"` when looking for a status.
- The flow's shoppers and carts stay in the private DB; both test products are archived at the end.
