import { api } from "../../api.js";

// GET /cart/get-cart -> 200 { cart: { cartItems: [{ productId, quantity, subtotal }], totalPrice } }
// 404 { message: "Cart not found" } = the user has no cart yet: an empty cart, not an error.
export async function getCart() {
    try {
        const { data } = await api.get("/cart/get-cart");
        return data.cart;
    } catch (err) {
        if (err?.response?.status === 404) return null;
        throw err;
    }
}

// POST /cart/add-to-cart { productId, quantity, subtotal } -> 201 { message, cart }
// 400 { error } (bad id, quantity not a positive integer, negative subtotal) | 403 for admins.
// The server adds to an existing line: quantity and subtotal accumulate.
export async function addToCart({ productId, quantity, subtotal }) {
    const { data } = await api.post("/cart/add-to-cart", { productId, quantity, subtotal });
    return data;
}

// PATCH /cart/update-cart-quantity { productId, newQuantity } -> 200 { message, updatedCart }
// 400 { error } (bad id, quantity not a positive integer) | 404 { message } (no cart, item not in
// cart, product not found) | 403 for admins. The server computes subtotal and totalPrice.
export async function updateCartQuantity({ productId, newQuantity }) {
    const { data } = await api.patch("/cart/update-cart-quantity", { productId, newQuantity });
    return data;
}

// PATCH /cart/:productId/remove-from-cart (no body) -> 200 { message, updatedCart }
// 400 { error: "Invalid product ID" } | 404 { message } (no cart, item not in cart) | 403 for admins.
// The server rebuilds totalPrice from the lines left; the cart stays, with cartItems: [] when empty.
export async function removeFromCart(productId) {
    const { data } = await api.patch(`/cart/${productId}/remove-from-cart`);
    return data;
}

// PUT /cart/clear-cart (no body) -> 200 { message: "Cart cleared successfully", cart } with cartItems: []
// and totalPrice 0. 404 { message: "No items in cart." } (already empty) or { message: "Cart not found." }
// (no cart): both mean an empty cart, the store decides. 403 for admins.
export async function clearCartRequest() {
    const { data } = await api.put("/cart/clear-cart");
    return data;
}

// POST /orders/checkout (no body) -> 201 { message: "Ordered Successfully" } (no order body). The order
// copies the cart lines and totalPrice; the server does NOT empty the cart. 404 { message: "Cart not
// found." } or { message: "No Items to Checkout." } | 403 for admins.
export async function checkoutRequest() {
    const { data } = await api.post("/orders/checkout");
    return data;
}
