# Add to cart and navbar cart count

## Sub-features

- Product `/products/:productId`, shoppers only: banner (after a 201), QUANTITY with a − n + stepper (minimum 1, 44px buttons), ADD TO CART (primary) and, after a 201, VIEW CART (outlined, link to `/cart`).
- Banner: `Added <n> × <name> to your cart.`, `n` is the quantity of that click. The stepper keeps its value.
- Request: `POST /cart/add-to-cart` with `{ productId, quantity (whole number), subtotal (number = quantity x price, to cents) }`. The server adds to an existing line.
- Nav: the Cart link shows a badge with the total quantity from `GET /cart/get-cart` (404 = empty = no badge). Loaded after login and after a page reload; cleared on logout.
- Guests keep the Log in block. Admins see neither the block nor Add to cart, and make no cart call.

## How to get to it (user POV)

Sign in as a shopper (not the admin), open a product from the shop, pick a quantity, click ADD TO CART.

## Driving it with verify-pc

`npm run verify -- flow cart --width 390,1440` (each width runs light, then dark). It makes a test product with the admin API, registers a fresh shopper per theme (unique email), logs in through the form, and archives the test product at the end.
`npm run verify -- api POST /cart/add-to-cart '{"productId":"<id>","quantity":1,"subtotal":1}' --as admin --expect 403`.

## What proves it works

- `flow cart`: guest keeps Log in, no stepper; admin has no stepper, Cart link or badge and the server answers 403; `GET /cart/get-cart` is 404 for the new shopper before the first add; − at 1 stays 1; the POST body has an integer quantity and a numeric subtotal equal to quantity x price; the banner text is exact; the server line is quantity 2 then 3 (subtotal 39.98 then 59.97); badge 2 then 3 and still 3 after a reload; 8:4 row at 1440, stacked full width at 390; badge uses the Sakura token.

## Gotchas

- VIEW CART opens the cart page, see [cart-view.md](cart-view.md). This flow checks the href; `flow cart` also drives the page.
- Below 768px the nav is collapsed behind the menu button: the badge is in the DOM but hidden until the menu opens.
- The flow's shoppers and carts stay in the private DB (the product is archived).
