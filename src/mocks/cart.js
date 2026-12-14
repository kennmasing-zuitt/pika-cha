// Fixtures shaped like pika-cha-server responses (controllers/cart.js, auth.js).
import { activeProducts } from "./products.js";

const [first, second] = activeProducts;

// GET /cart/get-cart -> 200: two lines, 2 + 1 tins.
export const cartWithItems200 = {
    cart: {
        _id: "6650a1b2c3d4e5f607182961",
        userId: "6650a1b2c3d4e5f607182951",
        cartItems: [
            { productId: first._id, quantity: 2, subtotal: 3600, _id: "6650a1b2c3d4e5f607182962" },
            { productId: second._id, quantity: 1, subtotal: 1200, _id: "6650a1b2c3d4e5f607182963" },
        ],
        totalPrice: 4800,
        orderedOn: "2026-12-11T09:00:00.000Z",
        __v: 0,
    },
};

// GET /cart/get-cart -> 404: the user has no cart yet = empty cart.
export const cartNotFound404 = { message: "Cart not found" };

// POST /cart/add-to-cart -> 201 { message, cart } (two tins of the first product).
export const addedCart201 = {
    message: "Item added to cart successfully",
    cart: {
        _id: "6650a1b2c3d4e5f607182961",
        userId: "6650a1b2c3d4e5f607182951",
        cartItems: [
            { productId: first._id, quantity: 2, subtotal: 3600, _id: "6650a1b2c3d4e5f607182962" },
        ],
        totalPrice: 3600,
        orderedOn: "2026-12-11T09:00:00.000Z",
        __v: 0,
    },
};

// POST /cart/add-to-cart -> 400 (controllers/cart.js addToCart).
export const quantityInvalid400 = { error: "Quantity must be a positive integer" };

// verifyNonAdmin (auth.js): an admin on any /cart route gets 403.
export const forbiddenAdmin403 = { auth: "Failed", message: "Action Forbidden" };

// GET /cart/get-cart -> 200 with no lines (a cart that was emptied).
export const cartEmptyList200 = { cart: { cartItems: [], totalPrice: 0 } };

// GET /cart/get-cart -> 200: the two lines plus one whose product no longer exists.
export const cartWithMissingProduct200 = {
    cart: {
        ...cartWithItems200.cart,
        cartItems: [
            ...cartWithItems200.cart.cartItems,
            {
                productId: "6650a1b2c3d4e5f6071829ff",
                quantity: 4,
                subtotal: 400,
                _id: "6650a1b2c3d4e5f607182964",
            },
        ],
    },
};

// PATCH /cart/update-cart-quantity -> 200 { message, updatedCart } (controllers/cart.js updateCartQuantity).
// First product + to 3 x 1800 = 5400, second line unchanged, totalPrice = sum = 6600 (server maths).
export const quantityUpdatedUp200 = {
    message: "Item quantity updated successfully",
    updatedCart: {
        ...cartWithItems200.cart,
        cartItems: [
            { productId: first._id, quantity: 3, subtotal: 5400, _id: "6650a1b2c3d4e5f607182962" },
            { productId: second._id, quantity: 1, subtotal: 1200, _id: "6650a1b2c3d4e5f607182963" },
        ],
        totalPrice: 6600,
    },
};

// Same cart, first product - to 1 x 1800 = 1800, total 3000.
export const quantityUpdatedDown200 = {
    message: "Item quantity updated successfully",
    updatedCart: {
        ...cartWithItems200.cart,
        cartItems: [
            { productId: first._id, quantity: 1, subtotal: 1800, _id: "6650a1b2c3d4e5f607182962" },
            { productId: second._id, quantity: 1, subtotal: 1200, _id: "6650a1b2c3d4e5f607182963" },
        ],
        totalPrice: 3000,
    },
};

// PATCH /cart/update-cart-quantity -> 404 { message } (three cases in the controller).
export const itemNotFound404 = { message: "Item not found in cart" };
export const cartNotFound404Update = { message: "Cart not found." };
export const productNotFound404 = { message: "Product not found." };

// ECA-21: cents-level prices. Server subtotal = quantity x price (3 x 19.99 = 59.97, 2 x 24.5 = 49).
export const centsProducts = [
    {
        _id: "6650a1b2c3d4e5f607182971",
        name: "Cents Harvest 30g",
        description: "Priced to the cent.",
        price: 19.99,
        isActive: true,
        createdOn: "2026-12-01T08:00:00.000Z",
        __v: 0,
    },
    {
        _id: "6650a1b2c3d4e5f607182972",
        name: "Cents Blend 100g",
        description: "Priced to the cent.",
        price: 24.5,
        isActive: true,
        createdOn: "2026-12-01T08:05:00.000Z",
        __v: 0,
    },
];

// GET /cart/get-cart -> 200 for the cents products: 3 x 19.99 and 2 x 24.5.
export const cartWithCents200 = {
    cart: {
        _id: "6650a1b2c3d4e5f607182981",
        userId: "6650a1b2c3d4e5f607182951",
        cartItems: [
            {
                productId: centsProducts[0]._id,
                quantity: 3,
                subtotal: 59.97,
                _id: "6650a1b2c3d4e5f607182982",
            },
            {
                productId: centsProducts[1]._id,
                quantity: 2,
                subtotal: 49,
                _id: "6650a1b2c3d4e5f607182983",
            },
        ],
        totalPrice: 108.97,
        orderedOn: "2026-12-11T09:00:00.000Z",
        __v: 0,
    },
};

// PATCH /cart/update-cart-quantity -> 200: the first line + to 4 x 19.99 = 79.96, the second unchanged.
export const centsUpdatedUp200 = {
    message: "Item quantity updated successfully",
    updatedCart: {
        ...cartWithCents200.cart,
        cartItems: [
            {
                productId: centsProducts[0]._id,
                quantity: 4,
                subtotal: 79.96,
                _id: "6650a1b2c3d4e5f607182982",
            },
            cartWithCents200.cart.cartItems[1],
        ],
        totalPrice: 128.96,
    },
};

// ECA-22: GET /cart/get-cart -> 200 where JS addition of the line subtotals leaves a float tail
// (59.97 + 49 + 0.03 style sums); the page must show $108.97, never the raw number.
export const cartFloatTotal200 = {
    cart: {
        ...cartWithCents200.cart,
        totalPrice: 108.97000000000001,
    },
};

// ECA-23: PATCH /cart/:productId/remove-from-cart -> 200 { message, updatedCart } (controllers/cart.js
// removeFromCart). The cart document stays; totalPrice = sum of the subtotals left (server maths).
// First product removed: only the second line is left.
export const removedFirst200 = {
    message: "Item removed from cart successfully",
    updatedCart: {
        ...cartWithItems200.cart,
        cartItems: [
            { productId: second._id, quantity: 1, subtotal: 1200, _id: "6650a1b2c3d4e5f607182963" },
        ],
        totalPrice: 1200,
    },
};

// The last line removed: the cart is kept with no lines and totalPrice 0.
export const removedLast200 = {
    message: "Item removed from cart successfully",
    updatedCart: { ...cartWithItems200.cart, cartItems: [], totalPrice: 0 },
};

// PATCH /cart/:productId/remove-from-cart -> 400 (not an ObjectId).
export const invalidProductId400 = { error: "Invalid product ID" };

// ECA-24: PUT /cart/clear-cart -> 200 { message, cart } (controllers/cart.js clearCart): the cart document
// stays with no lines and totalPrice 0.
export const cleared200 = {
    message: "Cart cleared successfully",
    cart: { ...cartWithItems200.cart, cartItems: [], totalPrice: 0 },
};

// PUT /cart/clear-cart -> 404 when the cart has no lines, or when the user has no cart at all.
export const noItemsInCart404 = { message: "No items in cart." };
export const cartNotFoundOnClear404 = { message: "Cart not found." };

// ECA-25: POST /orders/checkout -> 201 { message } only: no order body, and the cart is NOT emptied
// (controllers/order.js checkout). 404 when the cart has no lines; "Cart not found." (no cart) is
// cartNotFoundOnClear404 above, same text.
export const checkedOut201 = { message: "Ordered Successfully" };
export const noItemsToCheckout404 = { message: "No Items to Checkout." };

// ECA-30: controllers/cart.js and order.js refusals (all 400 `{ message }`).
export const limitedSupply400 = { message: "Limited supply: max 5" };
export const productNotAvailable400 = { message: "Product is not available" };
export const unavailableItems400 = { message: "Remove unavailable items to check out." };

// GET /cart/get-cart -> 200: the first product at the cap (5 x 1800) and the second once.
export const cartAtCap200 = {
    cart: {
        ...cartWithItems200.cart,
        cartItems: [
            { productId: first._id, quantity: 5, subtotal: 9000, _id: "6650a1b2c3d4e5f607182962" },
            { productId: second._id, quantity: 1, subtotal: 1200, _id: "6650a1b2c3d4e5f607182963" },
        ],
        totalPrice: 10200,
    },
};

// GET /cart/get-cart -> 200: one line of an inactive product (id of outOfStockProduct / discontinuedProduct /
// archivedProduct, passed in) next to the first product.
export const cartWithLine200 = (productId) => ({
    cart: {
        ...cartWithItems200.cart,
        cartItems: [
            cartWithItems200.cart.cartItems[0],
            { productId, quantity: 1, subtotal: 900, _id: "6650a1b2c3d4e5f607182965" },
        ],
        totalPrice: 4500,
    },
});
