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
