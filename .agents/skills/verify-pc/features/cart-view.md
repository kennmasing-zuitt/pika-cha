# Cart page

## Sub-features

- Route `/cart` (name `Cart`, `meta.role` shopper). A guest goes to `/login`, the seed admin to `/admin`.
- Heading YOUR CART and KEEP SHOPPING (link to `/`) above the items; one row per cart line: tin (`TinImage`, product name), NAME, `$x.xx each`, quantity stepper (see Change quantity), the server's subtotal.
- ORDER SUMMARY card with Items = total quantity and TOTAL = the server's `totalPrice` (added by ECA-20; ECA-22 completes it). Summary right of the items from 1024px (380px wide), under them below.
- Names and prices come from `GET /products/:id`, one call per product. A failed call shows `Unavailable` (no price line); quantity and subtotal stay.
- No cart (`GET /cart/get-cart` 404) or an empty list: the card `Nothing in the bowl yet` / `Your cart is empty.` / KEEP SHOPPING, no summary, no alert. Any other get-cart failure shows the server message.
- Change quantity (ECA-20): each row has a pill stepper (− n +, 44px buttons, button names `Decrease/Increase quantity of <name>`). A click sends one `PATCH /cart/update-cart-quantity { productId, newQuantity }`; the row, subtotal, TOTAL, Items and the nav badge show the server's `updatedCart` after the 200 (then one `GET /cart/get-cart`). While any change runs every stepper button is disabled; the number never changes before the answer. − is disabled at 1 and the store refuses anything but a whole number >= 1. An error shows the server message under that row (`role="alert"`) and keeps the old cart. After the answer focus returns to the button used (to + when − just became disabled).
- Row subtotal (ECA-21): the subtotal is the server's `cartItems[].subtotal` (never recomputed) through `formatPrice` (USD, 2 decimals, thousands separators), 20px, `tabular-nums`, Text colour, right-aligned on the stepper's line (390: under the price each; 1440: right of it). It equals quantity x `GET /products/:id` price and follows the server after a quantity change. No client code was needed: ECA-19/20 had built it; ECA-21 added the tests and flow checks.
- Left to later cards: TOTAL review (ECA-22), REMOVE (ECA-23), CLEAR CART (ECA-24), CHECK OUT (ECA-25).

## How to get to it (user POV)

Sign in as a shopper, click Cart in the nav (or VIEW CART after adding a tin).

## Driving it with verify-pc

`npm run verify -- flow cart --width 390,800,1440` (each width runs light, then dark; 128 checks per width). It registers a fresh shopper per theme, opens `/cart` before the first add (empty state), then adds product A x3, product B x1 and a line with an unknown product id x4 through the API and opens `/cart` again; then it changes B: + (PATCH held), −, − at 1, and + after B was removed through the API.
`npm run verify -- text main` after `go /cart` shows the page text.

## What proves it works

- `flow cart` (390, 800, 1440; 80 checks each, all ok): `GET /cart/get-cart` is 404 for the new shopper in the API and in the browser; the empty card lines are exactly the two approved ones plus KEEP SHOPPING, no summary, no alert; with 3 lines every row's name, `$x.xx each`, quantity and subtotal equal `GET /cart/get-cart` + `GET /products/:id`; the unknown product's row reads `Unavailable`; one `GET /products/:id` per product in the browser; Items = 8; summary right of the items at 1440 (list 868px, summary 380px), under them at 390 and 800; hit areas 44px+; tin images load; title and card colours equal theme.css in both themes; no sideways scroll.
- `flow cart` (390, 1440; 116 checks each, all ok), Change quantity: API `update-cart-quantity` 400 `Quantity must be a positive integer` for 0, 1.5 and -1, 400 `Invalid product ID`, 404 `Item not found in cart`, admin 403, and none of them changes the cart; with the PATCH paused (CDP `Fetch.enable` on a second connection) all six stepper buttons are disabled and B still shows 1; after continuing B shows 2, subtotal 49.00 = 2 x 24.50 (server maths), and row subtotal, TOTAL, Items and badge equal `GET /cart/get-cart`; the browser sent exactly one PATCH with `{ productId, newQuantity: 2 }`; A x3 and the unknown x4 are unchanged; focus is back on B's +; hit areas 44px+, TOTAL uses tabular numbers and the Border token; − gives B 1 and is then disabled, a click adds no PATCH; after B is removed via the API, + shows `Item not found in cart` under B only, quantity, subtotal, TOTAL, Items and badge unchanged. Shots: `cart-quantity-<theme>-<width>`, `cart-quantity-error-<theme>-<width>`.
- `flow cart` (390, 1440; 128 checks each, all ok), Row subtotal (ECA-21): after the adds A x3 (19.99) shows `$59.97` and B x1 (24.50) `$24.50`, each equal to usd(quantity x `GET /products/:id` price) and to `GET /cart/get-cart`; every subtotal matches `^\$\d{1,3}(,\d{3})*\.\d{2}$` with computed `font-variant-numeric` tabular-nums and the Text token; right edge = row edge, one 44px line, same line as the stepper and right of it, no sideways scroll; after + B shows `$49.00` (2 x 24.50) and A is still `$59.97`; after - B is back to `$24.50`. Shots: `cart-subtotal-<theme>-<width>`, `cart-subtotal-changed-<theme>-<width>`; compared with Figma 20:4847 / 20:5109 (REMOVE, ECA-23, not built yet).
- Redirects: admin typing `/cart` lands on `/admin` with 0 `/cart/*` requests and the API answers 403; guest lands on `/login`.
- Unit: `src/mods/cart/CartPage.test.js`, `src/mods/cart/cart.store.test.js`, `src/mods/cart/CartRow.test.js`, `src/mods/cart/QuantityStepper.test.js`, `src/router/index.test.js`.

## Gotchas

- A disabled button drops focus, so the row puts it back after the answer; `.click()` from the flow does not focus, so the focus checks read `document.activeElement` after the answer only.
- The stepper's QUANTITY label stays in the DOM (`visually-hidden`) as the group's name; match visible text with `.label:not(.visually-hidden)`.

- CSS uppercases headings and the link: compare `textContent`, not `innerText`.
- The flow's `Unavailable` line uses an id the server accepts in add-to-cart (201) but `GET /products/:id` answers 404.
- Preflight `OPTIONS` answers show up in the network log: ignore `type: "Preflight"` when looking for a status.
- The flow's shoppers and carts stay in the private DB; both test products are archived at the end.
