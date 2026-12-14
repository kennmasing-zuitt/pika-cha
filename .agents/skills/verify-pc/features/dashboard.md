# Admin dashboard: Orders, Users, turn off, Make admin

## Sub-features

- `/dashboard` (admin only, name `Dashboard`, ECA-34). `/admin` is a redirect to it. Guest -> `/login`, shopper -> `/` (the shop; no Dashboard item in a shopper's nav).
- One route, three views by `?view=`: none or an unknown value = Products ([admin-products.md](admin-products.md)), `?view=orders` = Orders, `?view=users` = Users. No tabs on the page.
- Nav (admin): SHOP, DASHBOARD ▾, LOG OUT. From 768px the DASHBOARD button opens a small menu (Products, Orders, Users; 44px rows, the current view marked with `aria-current` and an underline); Esc, a click outside and a route change close it, Esc returns the focus to the button. Below 768px the button is a plain DASHBOARD label and the three links are always shown nested under it in the drawer.
- Orders: h1 ORDERS; one card per user e-mail (name under it), the user with the newest order first; per order the date (`14 Dec 2026`, UTC), one `<name> × <n>` line per item and TOTAL. An order whose user is gone is grouped as "Unknown user"; an item whose product is missing from `GET /products/all` reads "Couldn't load this item". Empty: "No orders yet." (TODO(ECA-34): Kenneth confirms).
- Users: h1 USERS; one headerless card list from `GET /users/all`: name, e-mail, an ADMIN chip, or SHOPPER and MAKE ADMIN. No password anywhere.
- MAKE ADMIN opens a confirm dialog ("Make <name> an admin?", the e-mail line, CANCEL, MAKE ADMIN). Only the confirm sends `PATCH /users/<id>/set-as-admin`; on 200 the row turns into the ADMIN chip. An error shows the server's text.
- Turning a product off opens a dialog ("Turn off <name>?", radios Out of stock (default) / Discontinued, CANCEL, TURN OFF). Only TURN OFF sends `PATCH /products/<id>/archive` with `{ reason: "out_of_stock" | "discontinued" }`. Turning on stays the plain switch. The reason shows on the product page and the cart row as a tag (ECA-30).
- Products table: header cells centred; price and status cells centred at 768px and up.

## How to get to it (user POV)

Sign in as the seed admin (you land on `/dashboard`). Open DASHBOARD in the nav and pick Orders or Users. On a phone: menu button, then Orders or Users under DASHBOARD.

## Driving it with verify-pc

`npm run verify -- flow dashboard --width 390,1440` (light then dark; shots `dashboard-<view>-<theme>-<w>`: products, price-error, turn-off, orders, users, make-admin, cart-tag, menu at 1440, drawer at 390). It makes five products and four shoppers through the API (names `ECA-34 <letter> <w> <hex>`, e-mails `verify-dash-<label>-<w>-<hex>@example.com`), places three orders, archives the products when it ends; the promoted user stays an admin in the private DB.
`npm run verify -- api GET /orders/all-orders --as admin --expect 200`; `api GET /users/all --expect 401`, `--as shopper --expect 403`, `--as admin --expect 200`.
`npm run verify -- api POST /products '{"name":"n","description":"d","price":0}' --as admin --expect 400`.
`npm run verify -- api PATCH /products/<id>/archive '{"reason":"discontinued"}' --as admin --expect 200` (then `/activate`); `'{"reason":"nope"}' --expect 400`.
`npm run verify -- api PATCH /users/<id>/set-as-admin --as admin --expect 200` (changes the private DB: use a user the flow made).

## What proves it works

- `flow dashboard --width 390,1440` (run 2026-12-14 against pika-cha-server e75f3bd): 52 checks pass at 390, 58 at 1440, light and dark.
- Guards: admin on `/dashboard` gets h1 PRODUCTS (one primary action, no tabs); the admin typing `/admin` ends on `/dashboard`; a guest on `/dashboard` ends on `/login`; the seed shopper ends on `/` with no Dashboard item in the nav.
- Menu at 1440: the button reads `Dashboard▾` (44px high), the menu is closed and the plain label hidden; open: Products, Orders, Users (44px+ rows, uppercase), Products `aria-current=page`; Esc closes it with the focus on the button; a real click at (4, 600) closes it. At 390: DASHBOARD label shown, button hidden, the three links shown under it, a tap on Users goes to `/dashboard?view=users` and closes the drawer.
- Products: every `th` computed `text-align: center` (5 of 5 at 1440), price and status cells `center`, name cell `start`. ADD PRODUCT with `0` shows `Price must be more than 0.` on `#product-price` (`aria-invalid`), the browser's POST count stays the same.
- Turn off (light): the click opens `Turn off <name>?` (modal, labelled by its title, Out of stock checked and focused, Discontinued, Cancel, Turn off, Surface background, rows 44px+, page locked) with no PATCH sent; Cancel and Esc send none and put the focus back on the switch; Discontinued sends one `PATCH /products/<id>/archive` with body `{"reason":"discontinued"}`, the chip turns Inactive, `GET /products/<id>` says `isActive:false`, `unavailableReason:"discontinued"`, the guest's product page tag reads `Discontinued`; the default sends `{"reason":"out_of_stock"}` and the tag reads `Out of stock`; the shopper holding it sees the tag on the cart row, CHECK OUT disabled and `Remove unavailable items to check out.`.
- API: `GET /orders/all-orders` 200 with `user` on every order; `GET /users/all` 401 / 403 / 200 with no `password`; `POST /products` price 0 is 400 `Price must be more than 0.`; archive with reason `nope` is 400 (`Reason must be out_of_stock or discontinued`) and the product stays active; `discontinued` is 200.
- Orders: h1 ORDERS; the page's groups (email, name, per order date, items, total) equal the groups built from `GET /orders/all-orders` (full list, newest first); the two fresh shoppers show 1 and 2 orders; label `Total` computed uppercase, card background = Surface, no table or tabs, no sideways scroll.
- Users: h1 USERS; the rows equal `GET /users/all` in order (name, e-mail, Admin chip or Shopper + Make admin); no `password` in the page text; 44px+ buttons.
- Make admin: the dialog title names the user, the line is `<email> gets full access to the dashboard. This can't be undone here.`, Cancel is focused first; Cancel sends no PATCH and focus returns to MAKE ADMIN; with the PATCH held (CDP Fetch) both buttons are disabled, a second click and Esc do nothing, one request; then exactly one `PATCH /users/<id>/set-as-admin`, the row shows the Admin chip, `GET /users/all` says `isAdmin:true`; the old token still gets 403, a fresh login gets 200 and opens `/dashboard`.
- `flow admin-products` (205 checks at 390 and at 1440): price 0 refused in the add form and the edit form with no POST / PATCH, and by the server (400, product unchanged); the switch steps go through the Turn off dialog.
- `flow login` (117 / 121 / 121 at 390 / 1440 / 2560), `nav` (79 / 17), `cart` (274 / 274 / 276 at 390 / 800 / 1440), `catalog`, `register`, `smoke`, `theme`, `notfound` and `fit wide` all pass.

## Gotchas

- A promoted user's old token has no `isAdmin`: the server answers 403 until they log in again (the flow checks both).
- The product page shows the Out of stock / Discontinued tag to guests and shoppers, not to admins: the flow looks as a guest and a shopper.
- The dark run turns nothing off and promotes nobody (X and s3 are already changed after the light run): it opens the dialogs on Z and s2 and cancels.
- Order dates are UTC: the flow formats `orderedOn` with `Intl` en-GB and `timeZone: "UTC"` to compare.
- The orders list is the whole private DB, so the flow compares the full list with `GET /orders/all-orders`, never a fixed count.
- A script `.click()` does not focus the button: the flow calls `focus()` first so "focus returns to the opener" is tested like a real click.
- The `.cm-dash-button` is `display: none` below 768px and the label is `display: none` from 768px; read `getComputedStyle(...).display`, not `offsetParent`.
