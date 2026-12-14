---
name: verify-pc
description: Use to prove a pika-cha client change works against the real local server (verify CLI).
---

# verify-pc

`npm run verify` drives the built client in headless Chrome against a private local stack and saves
proof (JSON and screenshots). Core: `scripts/verify/core.mjs` + `cli.mjs` (Hermes skill verify-core,
version 1, copied unchanged). Project layer: `scripts/verify/project.mjs`, `stack.mjs`.

## Launch

Stop any dev server on :5173 first (`up` refuses when it is busy).

    npm run verify -- up [--label name] [--no-build]

`up` starts, as one process group: a private mongod (`.verify/mongo`), `npm run seed` and `npm start`
in the read-only `pika-cha-server` checkout (default `../pika-cha-server`, or `PIKA_CHA_SERVER`;
env vars only, no `.env` written there), two fixture products added through the admin API, then the
client built into `.verify/dist` with `VITE_API_URL` pointing at that server and served by
`vite preview` on http://localhost:5173. Needs Chrome (`CHROME_BIN` or `~/.cache/ms-playwright`) and
mongod (`MONGOD_BIN` or `~/.local/opt/mongodb-*/bin/mongod`). The committed `dist/` is never touched.
A failed `up` stops everything it started.

## Doctor

`npm run verify -- doctor` must print `"ok": true` before you trust a run. It checks processes,
mongod port, the "API is now online" log line, both `Seeded` lines, `GET /products/active` 200, page
origin, build freshness (source revision and a digest of `.verify/dist`), no `.env` in either repo
and a clean server checkout. After editing `src/`, `doctor` fails until `down` + `up`.

## Drive

- `flow --list`; `flow smoke --width 390,1440`: home page, browser `GET /products/active` is 200,
  list equals the API's names, approved copy, no sideways scroll, no console errors.
- `flow notfound --width 390,1440`: unknown path `/nope`, h1 `404` inside `main`, nav and footer present,
  not flush left, no sideways scroll.
- `flow nav --width 390,1440` (ECA-33): phone bar (cart icon + count beside the menu button), right drawer, three ways to close it with focus return, desktop row unchanged; light and dark; shots `nav-closed-<role>-<w>`, `nav-drawer-<role>-390`.
- `flow theme --width 390,1440`: theme toggle on `/` and `/nope` (rightmost, 44x44, labelled; at 390 inside the opened drawer), click flips and survives reload,
  device default both ways, no wrong theme while loading, dark colour values; shots `theme-light-<w>`, `theme-dark-<w>`.
- `flow cart --width 390,800,1440`: add to cart on the product page with a fresh registered shopper against the local server
  (POST body, banner, VIEW CART, 8:4 row, navbar badge 2 then 3, reload), guest and seed admin views, and the cart page
  (empty state, rows equal the API, `Unavailable` row, ORDER SUMMARY, layout at 390/800/1440, `/cart` redirects); light and dark.
- `flow login --width 390,1440,2560`: Log in against the local server (wrong password, unknown email, shopper and admin
  sign-in, reload, Log out, `/dashboard` and `/admin` guards, after-register notice, logged-in guard on `/login` and `/register` (ECA-31), nav and footer per role), light and dark;
  shots `login-<state>-<w>[-dark]`.
- `flow dashboard --width 390,1440` (ECA-34): admin `/dashboard` (guards, DASHBOARD menu at 1440 / drawer list at 390, Products with centred headers and the price-0 error, Turn off reasons, Orders grouped by e-mail, Users, Make admin with the PATCH held), light and dark; shots `dashboard-<view>-<theme>-<w>`. Also `api GET /orders/all-orders|/users/all`.
- `flow account --width 390,1440` (ECA-35): Profile (details equal `GET /users/details`, change password: blocked, wrong current 401, valid 200 and the new password logs in), Order history (fresh shopper 404 empty state, two orders equal `GET /orders/my-orders`), Featured on Home (top 3 of `GET /products/active` by `createdOn`), guards (guest, admin) and the Orders/Profile nav links (navbar at 1440, drawer tap at 390), light and dark; shots `account-<screen>-<theme>-<w>`.
- `fit wide`: nav, main and footer each in a centred container of min(viewport, 1920)px, backgrounds full width, no sideways scroll.
- `api GET /products/active --expect 200`; `api GET /users/details --as admin|shopper`. Tokens and
  password hashes are redacted. Seed logins are read from the server's `seed.js`, never printed.
- `shot [path] [--width 390,1440]`, `text [selector]`, `eval <js>`, `go <path>`, `reset`.
- Use `localhost`, never `127.0.0.1`: the server's CORS allows only http://localhost:5173 and :8000.

## Evidence

Screenshots go to `.verify/evidence/<label>/` and survive `down`. Redirect command output to the
ticket's `verify/` folder.

## Cleanup

`npm run verify -- down [--dry-run]` stops the groups `up` recorded (by pid group, never by name).
Check with `ps -eo pid,args | grep pika-cha`.

## Helpers

Add a flow: an entry in `flows` in `project.mjs` (`run(page, { width, state, shot })` returns
`{ ok, checks }`). Add a route: a row in `features/README.md` and a `tour`/flow stop.

## Keep it current

One row per router path in `features/README.md` (`src/router/index.js`). Every proof line comes from
a run, not from a ticket title. Core files change in the Hermes skill first, then are copied here.
