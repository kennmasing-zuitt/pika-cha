# Log in, session, role nav and footer

## Sub-features

- `/login`: Email and Password, one "Log in" button, "New here? Register". Empty fields show "Enter your email." / "Enter your password." and send nothing.
- Server answers: 401 and 404 both show the banner "Email or password is wrong." (no token saved, values kept); 400 and other errors show the server's text.
- 200: token saved in `localStorage.token`, `GET /users/details` loads the user; shopper goes to `/`, admin to `/admin` (the products list, h1 "Products", see admin-products.md).
- Reload: the saved token is checked once per page load (`auth.restore()` in the router guard). 401/403/404 clear it; other errors keep it.
- `/login?registered=1`: success notice (`data-state="registered"`, `role=status`), hidden on submit.
- Nav per role (theme toggle always last): guest Shop / Log in / Register; shopper Shop / Cart / Log out; admin Shop / Dashboard / Log out. Brand "Pika Cha" + 抹茶.
- Footer: wordmark, approved line, 一期一会, "© 2026 PIKA CHA".
- `/admin` is admin-only: a guest is sent to `/login`, a shopper to `/`.

## How to get to it (user POV)

Click Log in in the nav, or finish Register. Log out is the last link of the shopper and admin nav.

## Driving it with verify-pc

`npm run verify -- flow login --width 390,1440,2560` (light and dark in one run). Seed logins are read from the server's `seed.js` and never printed. `api GET /users/details --as shopper|admin`.

## What proves it works

- `flow login`: browser sees 401 (wrong password), 404 (unknown email), 400 (no "@"); 200 plus details 200 for the seeded shopper (lands on `/`) and admin (lands on `/admin`, h1 "Products"); a token fetched from the page returns the seeded email and the right `isAdmin` from the server; reload keeps path, token and nav; Log out gives `/login`, token null and the guest nav; guest on `/admin` ends on `/login`, shopper on `/`; error and success banners use their own token colours in both themes; two columns and a 480px form column at 1440 and 2560, stacked with a 180px art banner at 390; three 1920-capped containers at 2560.

## Gotchas

- Cart link goes to `/cart`, which has no page until S72 (404 page).
- Hidden nav links (390px, menu closed) have `textContent` but no `innerText`: the flow reads `textContent`.
- The page keeps its token across `navigate`: the flow clears `localStorage` at the start and in `finally`.
