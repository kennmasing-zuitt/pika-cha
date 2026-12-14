# Mobile nav

## Sub-features

- Below 768px the bar (64px with its border) holds the brand, a cart icon with the total quantity (shoppers only) and the menu button (44x44 at x=326, y=10 at 390). No link text and no theme switch in the bar. Guests and admins get the menu button only.
- The menu button opens a Bootstrap offcanvas (`#main-nav`, placement end): 310px wide at 390, full height, Surface background, a 40% Primary Deep backdrop. Links per role, then the theme switch. Its own menu button ("Close menu") sits at the same x, y, width and height as the bar's ("Open menu").
- From 768px the same element is a static inline row: links, then the theme switch. Nothing of the phone bar shows.
- The drawer closes on a tap outside, Escape, its menu button, and on any route change (link tap, Log out).

## How to get to it (user POV)

Open any page on a phone. Tap the three-line button at the right of the bar.

## Driving it with verify-pc

`npm run verify -- flow nav --width 390,1440` (light and dark). Taps and Escape are real CDP input events. Also re-run `login` and `theme` (they read the drawer) and `cart` (Tab walk).

## What proves it works

- `flow nav` at 390: per role (fresh shopper with 3 tins, a shopper with no cart, the seed admin, a guest) bar height 64, brand x=20, menu button 44x44 at (326,10), no visible `.nav-link` or `.cm-theme-toggle`; shopper cart icon named "Cart" with pill text equal to the page's own `GET /cart/get-cart` total, within 16px left of the menu button; no pill at 404; no cart icon for guest and admin; same bar on `/`, `/cart`, `/login`, `/dashboard` and `/nope` per role.
- Open drawer: x 80..390, height = viewport, backdrop computed colour = Primary Deep at opacity 0.4, focus inside, body `overflow: hidden`; link text at x=108, 80px pitch, theme switch 44x44 at x=104; close button rect equal to the bar's menu button.
- Each of tap outside (20,400), Escape and the drawer button: `.show` and backdrop gone, body unlocked, focus on the bar's menu button. A tap on ORDERS (the shopper's own link, or the one under DASHBOARD for the admin) and on LOG OUT closes it. Shopper links: SHOP / CART / ORDERS / PROFILE / LOG OUT; admin: SHOP / DASHBOARD / PROFILE / LOG OUT (ECA-35).
- Admin drawer (ECA-34): SHOP, DASHBOARD (a plain label, 80px row) with PRODUCTS / ORDERS / USERS nested under it (x=128, 44px rows, Products marked on the dashboard), LOG OUT, theme switch; the 80px pitch is measured on the label rows. At 1440 the DASHBOARD button opens a small menu, see dashboard.md.
- `flow nav` at 1440: no menu button, cart icon, drawer header or backdrop visible; `#main-nav` is `position: static`; the theme switch is the only, rightmost 44x44 item; links 44px+.
- Screenshot compare (PIL, outside the flow): glyph of the menu button identical in `nav-closed-*-390` and `nav-drawer-*-390` crops at (326,10,44,44); the 1440 nav band (y 0..72) of `login-*-1440` and `theme-*-1440` equals the same shots from main.

## Gotchas

- Bootstrap 5.3.9 hard-codes the backdrop colour and opacity (`#000`, `.5`); the 40% Primary Deep is set on `.offcanvas-backdrop` and `.offcanvas-backdrop.show` in `ceremonial-mischief.css`.
- Bootstrap JS comes only from `AppLayout.vue` (`import { Offcanvas } from "bootstrap"`). Do not add the bundle back to `main.js`: the data-api would register twice and the button would open then shut.
- The closed drawer is `visibility: hidden`, so it is not tabbable; a script `.click()` on its Log out button still works (the `login` flow relies on it).
- A hidden `.cm-cart-link` (`d-md-none`) is still in the DOM at 1440; check boxes, not `querySelector` hits.
- Unit tests (`AppLayout.test.js`) open the drawer through `Offcanvas.getOrCreateInstance(el).show()` with the layout attached to `document.body`; jsdom has no layout, so geometry is proved in the flow only.
