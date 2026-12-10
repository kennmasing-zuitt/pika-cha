# API — base URL and endpoints (ECA-7, S70-01)

Decision: the client uses the Capstone 2 server `kennmasing-zuitt/pika-cha-server`
(branch `master`, read at `e39e803`) as its API. The server is frozen until after
the Capstone 3 submission: build against it as it is.

## Base URL

| Where                 | `VITE_API_URL`                                                      | State                                      |
| --------------------- | ------------------------------------------------------------------- | ------------------------------------------ |
| Local (use this)      | `http://localhost:4000`                                             | Works. Server `.env` sets `PORT=4000`.     |
| Deployed (AWS Lambda) | `https://xcfgw97zrh.execute-api.us-east-2.amazonaws.com/production` | Returns 500 on every route. Don't use yet. |

- Copy `.env.example` to `.env`. Never commit `.env`.
- Run the client on `http://localhost:5173`: the server's CORS allows only
  `:5173` and `:8000`.
- Whether the deployed API gets fixed before S74-02 is an open decision for the
  team.

## Auth

`POST /users/login` returns `{ access }`. Save it as `localStorage.token`;
`src/api.js` sends `Authorization: Bearer <token>` on every request.

- **[user]**: any logged-in user.
- **[admin]**: `isAdmin: true` only.
- **[shopper]**: logged in and not an admin. The server answers admins with 403.

Error bodies use `{ message }` on users, cart-not-found and orders routes and
`{ error }` on products and cart validation: read both.

## Endpoints used by the MVP

### Users

| Method | Path              | Who    | Body / notes                                                                                                                                                                                                                                                                    |
| ------ | ----------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/users/register` | anyone | `firstName`, `lastName`, `email`, `mobileNo` (exactly 11 characters), `password` (8+). 201 on success. 400 `Invalid email format` / `Mobile number is invalid` / `Password must be atleast 8 characters long`. The 201 body includes the password hash: never store or show it. |
| POST   | `/users/login`    | anyone | `email`, `password`. 200 `{ access }`. 401 `Incorrect email or password`, 404 `No email found`, 400 `Invalid email format`.                                                                                                                                                     |
| GET    | `/users/details`  | user   | The user, including `isAdmin`. 404 `User not found`.                                                                                                                                                                                                                            |

### Products

| Method | Path                            | Who    | Body / notes                                  |
| ------ | ------------------------------- | ------ | --------------------------------------------- |
| GET    | `/products/active`              | anyone | Active products (catalog).                    |
| GET    | `/products/:productId`          | anyone | One product. 400 invalid id, 404 not found.   |
| GET    | `/products/all`                 | admin  | All products, active and inactive.            |
| POST   | `/products`                     | admin  | `name`, `description`, `price` (number). 201. |
| PATCH  | `/products/:productId/update`   | admin  | `name`, `description`, `price`.               |
| PATCH  | `/products/:productId/archive`  | admin  | Deactivate.                                   |
| PATCH  | `/products/:productId/activate` | admin  | Reactivate.                                   |

Product fields: `name`, `description`, `price`, `isActive`. No image field: use
the one tin image for every product.

### Cart (shopper only)

| Method | Path                                | Body / notes                                                                 |
| ------ | ----------------------------------- | ---------------------------------------------------------------------------- |
| GET    | `/cart/get-cart`                    | 200 `{ cart }`. **404 = no cart yet: show the empty cart.**                  |
| POST   | `/cart/add-to-cart`                 | `productId`, `quantity` (positive integer), `subtotal` (`quantity × price`). |
| PATCH  | `/cart/update-cart-quantity`        | `productId`, `newQuantity`.                                                  |
| PATCH  | `/cart/:productId/remove-from-cart` | —                                                                            |
| PUT    | `/cart/clear-cart`                  | 404 when the cart is already empty.                                          |

Cart items carry `productId` only: fetch names with `GET /products/:productId`.

### Orders (shopper only)

| Method | Path               | Body / notes                                                                                                                                                |
| ------ | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/orders/checkout` | Creates the order (201). **It does not empty the cart:** call `PUT /cart/clear-cart` next. If that fails, still show "Order placed"; never resend checkout. |

## Other server routes (not in the MVP cards)

`POST /users/check-email`, `PATCH /users/:id/set-as-admin`,
`PATCH /users/update-password`, Google OAuth routes under `/users`,
`POST /products/search-by-name`, `POST /products/search-by-price`,
`GET /orders/all-orders` (admin), `GET /orders/my-orders` (shopper),
`/examples` (boilerplate). Don't wire these unless a card asks.
