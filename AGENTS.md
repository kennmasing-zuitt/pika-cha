# AGENTS.md — pika-cha (frontend)

Rules for anyone (person or agent) building this app.

## Sources of truth

1. **Screens:** Figma, linked in `docs/design/figma.md`.
2. **Tokens and visual rules:** `DESIGN.md`; code tokens in
   `src/styles/theme.css`.
3. **API:** `kennmasing-zuitt/pika-cha-server` (branch `master`).
4. **Scope:** Trello S70–S74. Anything else is Post-MVP. Don't build it.

## UI rules

- Use the tokens in `theme.css`. Don't hard-code colours.
- Support **both themes** on every screen. Light is the default; dark is
  Forest + leaf. Set `data-theme` on `<html>`, save the user's choice in
  `localStorage`, and otherwise follow `prefers-color-scheme`.
- Put all content in one centred container, **max 1920px**. Nav and footer
  backgrounds may span the viewport; their content stays inside.
- Keep copy minimal. Use only the approved lines in `DESIGN.md` → Copy.
  Field labels and error messages are always allowed. Don't add counts,
  repeated taglines or extra helper text.
- The footer is the only place for the tagline.
- One primary action per view.
- Every interactive element: visible focus (paper-cut rim), 44×44px minimum
  hit area on touch.

## Backend contract (frozen until after the Capstone 3 submission)

Don't change `pika-cha-server` for MVP work. Build against it as it is.

- **Base URL:** `VITE_API_URL`. Locally the server allows the frontend on
  `http://localhost:5173` (and `:8000`).
- **Auth:** `POST /users/login` returns `{ access }`. Send
  `Authorization: Bearer <access>` on protected routes. `GET /users/details`
  returns the user, including `isAdmin`.
- **Register:** `POST /users/register` with `firstName`, `lastName`, `email`,
  `mobileNo`, `password`. `mobileNo` must be **exactly 11 characters**.
  Password must be at least 8 characters. Show these rules in the field
  errors.
- **Products:** `GET /products/active` (shop), `GET /products/:id`.
  Admin: `GET /products/all`, `POST /products`, `PATCH /products/:id/update`,
  `PATCH /products/:id/archive`, `PATCH /products/:id/activate`.
  Fields: `name`, `description`, `price`, `isActive`. No image, grade or
  origin field.
- **Cart and checkout are non-admin only** (the server rejects admins). Admins
  see the dashboard, not the cart.
- **Cart:** `GET /cart/get-cart` returns **404 when the user has no cart**:
  show the empty cart, not an error. `POST /cart/add-to-cart` needs
  `productId`, `quantity` and `subtotal` (send `quantity × price`).
  `PATCH /cart/update-cart-quantity` takes `productId`, `newQuantity`.
  `PATCH /cart/:productId/remove-from-cart`, `PUT /cart/clear-cart`.
- **Checkout:** `POST /orders/checkout` (non-admin only) creates the order
  but **does not empty the cart**. After it succeeds, call
  `PUT /cart/clear-cart`. If clearing fails, still show "Order placed" and
  refresh the cart; never repeat the checkout call.
- Confirm exact paths against `routes/*.js` before wiring. Report a mismatch;
  don't patch the server.

Known server issues (fix after submission): checkout doesn't clear the cart;
registration rejects non-11-character phone numbers; the register response
includes the password hash (never store or display it).

## Git

- Branch per change, PR into `main`. Never commit `dist/`: Pages and the container build it from source.
- Conventional commit messages (`feat:`, `fix:`, `docs:`).
