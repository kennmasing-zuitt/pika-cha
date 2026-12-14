# Profile, Order history and Featured (ECA-35)

## Sub-features

- `/profile` (`meta.auth`, any logged-in user; a guest goes to `/login`): heading PROFILE, a card with NAME, EMAIL, MOBILE NUMBER read from the user the auth store already loaded (`GET /users/details`, no password), and a CHANGE PASSWORD card: CURRENT PASSWORD, NEW PASSWORD, CONFIRM NEW PASSWORD, one primary SAVE PASSWORD.
- Change password: empty current ("Enter your current password."), new under 8 ("Use 8 or more characters.") and a confirm that differs ("Passwords don't match.") block the submit; nothing is sent. A valid form sends `PATCH /users/update-password { currentPassword, newPassword }` (no confirm). 200 clears the fields and shows "Password changed." (TODO(ECA-35): Kenneth confirms). 401 shows "Current password is wrong." under CURRENT PASSWORD (fields kept); other errors show the server's text under the form.
- `/orders` (`meta.role: shopper`; guest to `/login`, admin to `/dashboard`): heading ORDER HISTORY, one card per order from `GET /orders/my-orders` (newest first): date ("14 Dec 2026"), `<name> × <n>` lines (names from `GET /products/:id`, one call per product; a failed one reads "Couldn't load this item"), TOTAL. 404 `No orders found` is the empty card: "No orders yet." + primary KEEP SHOPPING link to `/`.
- Home: FEATURED above "Shop all": the 3 newest active products by `createdOn` (`pickFeatured`), hidden when there are none; one column below 768px, three from 768px.
- Nav: shopper Shop / Cart / Orders / Profile / Log out; admin Shop / Dashboard / Profile / Log out (no Orders link, no `/orders`). One list feeds the navbar row and the drawer; the 390 bar stays brand + cart icon + menu button.

## How to get to it (user POV)

Log in, then Orders or Profile in the nav (the menu button on a phone). Featured is on `/` for everyone.

## Driving it with verify-pc

`npm run verify -- flow account --width 390,1440` (light and dark in one run). `api GET /users/details --as shopper`, `api GET /orders/my-orders --as admin --expect 403`, `api PATCH /users/update-password '{"currentPassword":"wrong-pass","newPassword":"longenough1"}' --as shopper --expect 401`. The flow registers fresh shoppers, so it never changes the seed password.

## What proves it works

- `flow account`: guest on `/profile` and `/orders` ends on `/login`; Profile values equal `GET /users/details`; the three validation lines show with no PATCH; a wrong current password sends one PATCH (browser sees 401) and shows the server's text with `aria-invalid`/`aria-describedby`, the old password still logs in; a valid change sends one PATCH (200) with exactly `currentPassword` and `newPassword`, the new password logs in and the old one answers 401; fresh shopper `/orders` shows the empty card (browser saw 404); two API orders appear newest first with date, lines and TOTAL equal to the API; admin `/orders` ends on `/dashboard` with no `GET /orders/my-orders` from the page; FEATURED names equal the top 3 of `GET /products/active` by `createdOn`, above Shop all, 3 columns at 1440 and 1 at 390; 640px centred column at 1440; 44px+ inputs and buttons; theme tokens in both themes; at 390 the bar is 64px with no row under it and a real tap on PROFILE in the drawer opens `/profile`; at 1440 the theme switch is the rightmost bar item.
- Shots: `account-profile`, `account-profile-errors`, `account-profile-wrong`, `account-profile-saved` (light), `account-orders`, `account-orders-empty`, `account-home-featured` (`-full` for the whole page), each `-light|dark-<w>`.

## Gotchas

- Featured repeats products that are also in "Shop all": flows that count catalog cards use `.cm-product-grid .cm-product-card`.
- Preflight OPTIONS answers also appear in the network log: filter responses by `type` Fetch/XHR before reading a status.
- The mobile number is shown as the server stores it (no spacing).
