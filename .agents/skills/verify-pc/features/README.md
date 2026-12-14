# Feature map

| route                  | feature                                                              | tickets                                                |
| ---------------------- | -------------------------------------------------------------------- | ------------------------------------------------------ |
| `/`                    | [Home: catalog of active products](home.md)                          | ECA-8, ECA-9, ECA-12                                   |
| `/products/:productId` | [Product page, guest account message](catalog-product.md)            | ECA-12                                                 |
| `/products/:productId` | [Add to cart and navbar cart count](cart-add.md)                     | ECA-18                                                 |
| `/:pathMatch(.*)*`     | [404 page (`ErrorPage`) inside the layout](not-found.md)             | ECA-8, ECA-9                                           |
| `/cart`                | [Cart page: items, empty state, summary, checkout](cart-view.md)     | ECA-19, ECA-20, ECA-21, ECA-22, ECA-23, ECA-24, ECA-25 |
| `/login`               | [Log in, session, role nav and footer](login.md)                     | ECA-11, ECA-31                                         |
| `/dashboard`           | [Admin products list](admin-products.md)                             | ECA-11, ECA-14, ECA-15, ECA-17, ECA-34                 |
| `/dashboard`           | [Admin dashboard: Orders, Users, turn off, Make admin](dashboard.md) | ECA-34                                                 |
| `/admin`               | redirects to `/dashboard` ([dashboard.md](dashboard.md))             | ECA-34                                                 |
| `/profile`             | [Profile and change password](account.md)                            | ECA-35                                                 |
| `/orders`              | [Order history](account.md)                                          | ECA-35                                                 |
| `/`                    | [Featured products above Shop all](account.md)                       | ECA-35                                                 |
| every route            | [Theme switch in the nav and 1920px page width](theme.md)            | ECA-9                                                  |
| every route            | [Mobile nav: bar, cart count and right drawer](nav.md)               | ECA-33                                                 |
