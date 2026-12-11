# Feature map

| route                  | feature                                                   | tickets              |
| ---------------------- | --------------------------------------------------------- | -------------------- |
| `/`                    | [Home: catalog of active products](home.md)               | ECA-8, ECA-9, ECA-12 |
| `/products/:productId` | [Product page, guest account message](catalog-product.md) | ECA-12               |
| `/:pathMatch(.*)*`     | [404 page (`ErrorPage`) inside the layout](not-found.md)  | ECA-8, ECA-9         |
| `/login`               | [Log in, session, role nav and footer](login.md)          | ECA-11               |
| `/admin`               | [Admin placeholder behind the role guard](login.md)       | ECA-11               |
| every route            | [Theme switch in the nav and 1920px page width](theme.md) | ECA-9                |
