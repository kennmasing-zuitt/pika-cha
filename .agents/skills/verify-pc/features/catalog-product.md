# Catalog and Product page

## Sub-features

- Home `/`: cards for the active products only (`GET /products/active`; an `isActive: false` item is dropped).
- Card: tin well, name, description, price as USD (`Intl`, 1800 -> $1,800.00), "View". The whole card links to `/products/<_id>`.
- Product `/products/:productId` (public): name, description, price, tin well; "Back to shop".
- Guest: "You need an account to add to cart." and one primary Log in link to `/login`. Shoppers get Add to cart ([cart-add.md](cart-add.md)); admins see neither.
- Errors from the server are shown as is: 400 `Invalid product ID`, 404 `Product not found`.
- One tin image for every product (the server has no image field). Light tin in light, leaf tin in dark.

## How to get to it (user POV)

Open http://localhost:5173/ and click a card, or open `/products/<_id>` directly. No sign-in needed.

## Driving it with verify-pc

`npm run verify -- flow catalog --width 390,1440` (each width runs light, then dark). It creates test products through the admin API (random suffix), archives one, and archives the test products again when it ends.
`npm run verify -- api GET /products/<id> --expect 200`, `api PATCH /products/<id>/archive --as admin --expect 200`.

## What proves it works

- `flow catalog`: card names equal `GET /products/active` (same set, order, count); the archived name is not on the page; name, description, USD price and link per card equal the API; 2 columns at 390, 4 at 1440; exactly one tin image visible per card and loaded; body, card and well colours equal the theme tokens; card 2 opens `/products/<_id>` and h1, description, price equal `GET /products/<id>`; guest message exact, Log in link `/login`, no Add to cart text or button; Back to shop returns to `/`; bad and unknown id show the server text; the seeded shopper sees no message and no Log in link, and sees the stepper and ADD TO CART.
- Run result for ECA-12: 50 checks pass at 390 and 1440.

## Gotchas

- `GET /products/:id` does not check `isActive`: an archived product still opens by URL.
- Prices are plain numbers with no unit; the client shows them as USD.
- Both tin images are in the DOM; CSS shows one by `[data-theme]`, so count visible images, not all.
- The Home hero is also an `h1`: wait for `.cm-product-title` on the Product page, not `main h1`.
- Test products stay in the private DB (archived); names carry a random suffix so reruns do not clash.
